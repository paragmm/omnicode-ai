import { ChildProcessWithoutNullStreams, spawn } from 'child_process';
import * as fs from 'fs/promises';
import * as path from 'path';

export interface McpServerConfig {
  command: string;
  args?: string[];
  env?: Record<string, string>;
}

export interface McpConfigFile {
  mcpServers?: Record<string, McpServerConfig>;
}

export interface McpRemoteTool {
  serverName: string;
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

interface PendingRpc {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
}

class StdioMcpConnection {
  private process?: ChildProcessWithoutNullStreams;
  private buffer = '';
  private nextId = 1;
  private readonly pending = new Map<number, PendingRpc>();

  constructor(
    readonly serverName: string,
    private readonly config: McpServerConfig,
    private readonly cwd: string
  ) {}

  async connect(): Promise<void> {
    this.process = spawn(this.config.command, this.config.args ?? [], {
      cwd: this.cwd,
      env: { ...process.env, ...(this.config.env ?? {}) },
      shell: process.platform === 'win32',
    });

    this.process.stdout.on('data', (chunk: Buffer) => {
      this.buffer += chunk.toString('utf8');
      const lines = this.buffer.split(/\r?\n/);
      this.buffer = lines.pop() ?? '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) {
          continue;
        }
        try {
          const msg = JSON.parse(trimmed) as {
            id?: number;
            result?: unknown;
            error?: { message?: string };
          };
          if (typeof msg.id === 'number' && this.pending.has(msg.id)) {
            const p = this.pending.get(msg.id)!;
            this.pending.delete(msg.id);
            if (msg.error) {
              p.reject(new Error(msg.error.message ?? 'MCP RPC error'));
            } else {
              p.resolve(msg.result);
            }
          }
        } catch {
          // Ignore non-JSON stdout lines
        }
      }
    });

    this.process.on('error', (err) => {
      for (const p of this.pending.values()) {
        p.reject(err);
      }
      this.pending.clear();
    });

    await this.request('initialize', {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'omnicode-ai', version: '0.0.1' },
    });
    this.notify('notifications/initialized', {});
  }

  async listTools(): Promise<McpRemoteTool[]> {
    const res = (await this.request('tools/list', {})) as {
      tools?: Array<{
        name: string;
        description?: string;
        inputSchema?: Record<string, unknown>;
      }>;
    };
    return (res?.tools ?? []).map((t) => ({
      serverName: this.serverName,
      name: t.name,
      description: t.description ?? `MCP tool ${t.name} from ${this.serverName}`,
      inputSchema: t.inputSchema ?? { type: 'object', properties: {} },
    }));
  }

  async callTool(
    name: string,
    args: Record<string, unknown>
  ): Promise<string> {
    const res = (await this.request('tools/call', {
      name,
      arguments: args,
    })) as {
      content?: Array<{ type?: string; text?: string }>;
    };
    if (!Array.isArray(res?.content)) {
      return JSON.stringify(res ?? {});
    }
    return res.content
      .map((c) => c.text ?? JSON.stringify(c))
      .join('\n');
  }

  private notify(method: string, params: Record<string, unknown>): void {
    if (!this.process?.stdin.writable) {
      return;
    }
    this.process.stdin.write(
      JSON.stringify({ jsonrpc: '2.0', method, params }) + '\n'
    );
  }

  private request(
    method: string,
    params: Record<string, unknown>
  ): Promise<unknown> {
    if (!this.process?.stdin.writable) {
      return Promise.reject(new Error(`MCP server ${this.serverName} not connected`));
    }
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`MCP request ${method} timed out`));
      }, 15_000);

      this.pending.set(id, {
        resolve: (val) => {
          clearTimeout(timer);
          resolve(val);
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        },
      });

      this.process!.stdin.write(
        JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'
      );
    });
  }

  dispose(): void {
    this.process?.kill();
    this.pending.clear();
  }
}

export class McpManager {
  private readonly connections = new Map<string, StdioMcpConnection>();
  private discoveredTools: McpRemoteTool[] = [];

  get stats(): { servers: number; tools: number } {
    return {
      servers: this.connections.size,
      tools: this.discoveredTools.length,
    };
  }

  async loadConfig(workspaceRoot: string): Promise<McpConfigFile> {
    const configPath = path.join(workspaceRoot, '.omnicode', 'mcp.json');
    try {
      const raw = await fs.readFile(configPath, 'utf8');
      return JSON.parse(raw) as McpConfigFile;
    } catch {
      return {};
    }
  }

  async connectAll(workspaceRoot: string): Promise<McpRemoteTool[]> {
    this.dispose();
    const config = await this.loadConfig(workspaceRoot);
    const servers = config.mcpServers ?? {};
    const tools: McpRemoteTool[] = [];

    for (const [name, srvConfig] of Object.entries(servers)) {
      if (!srvConfig.command) {
        continue;
      }
      const conn = new StdioMcpConnection(name, srvConfig, workspaceRoot);
      try {
        await conn.connect();
        const serverTools = await conn.listTools();
        this.connections.set(name, conn);
        tools.push(...serverTools);
      } catch {
        conn.dispose();
      }
    }

    this.discoveredTools = tools;
    return tools;
  }

  async callTool(
    serverName: string,
    toolName: string,
    args: Record<string, unknown>
  ): Promise<string> {
    const conn = this.connections.get(serverName);
    if (!conn) {
      throw new Error(`MCP server "${serverName}" is not connected.`);
    }
    return conn.callTool(toolName, args);
  }

  dispose(): void {
    for (const conn of this.connections.values()) {
      conn.dispose();
    }
    this.connections.clear();
    this.discoveredTools = [];
  }
}
