# Phase 1: Autonomous Agent Loop & Native Tool Calling

> **Objective:** Upgrade OmniCode AI from single-turn prompt/response into a true **multi-step autonomous agent** that can read files, search the codebase, edit files, run terminal commands, and check diagnostics in a loop until the task is complete.

---

## 1.1 Unified Tool-Calling Provider Interface

Extend `src/providers/baseProvider.ts` to support structured tool definitions and tool-call responses across all providers:

```typescript
export interface ToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, unknown>; // JSON Schema
}

export interface ToolCall {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
}

export interface ToolResult {
  toolCallId: string;
  name: string;
  output: string;
  isError?: boolean;
}
```

### Provider Adapter Updates
- **`OllamaProvider` (`src/providers/ollamaProvider.ts`):** Pass `tools` in `POST /api/chat` and parse `message.tool_calls` from NDJSON chunks. Fallback to XML/JSON tool-call parsing for local models that lack native tool-calling support.
- **`OpenAICompatibleProvider` (`src/providers/cloudProvider.ts`):** Pass `tools` and `tool_choice: "auto"`, stream `delta.tool_calls` chunks, and assemble arguments before invoking tools.
- **`AnthropicProvider` (`src/providers/cloudProvider.ts`):** Map to `tools` and handle `tool_use` content blocks + `tool_result` user messages.
- **`GeminiProvider` (`src/providers/cloudProvider.ts`):** Map to `functionDeclarations` and handle `functionCall` / `functionResponse` parts.

---

## 1.2 Native Agent Toolset (`src/agent/tools/`)

Create modular, sandboxed tools inside `src/agent/tools/`:

1. **`readFileTool.ts` (`read_file`)**
   - Parameters: `path`, `startLine?`, `endLine?`
   - Reads workspace-relative file with line numbers; rejects paths escaping workspace root.
   - Emits `Read` row to the Action Log.
2. **`writeFileTool.ts` (`write_file`) & `editFileTool.ts` (`edit_file`)**
   - `edit_file` accepts `path`, `target`, `replacement` (exact match replacement) and opens a `vscode.diff` review or applies directly depending on user Auto-Approve setting.
   - Automatically runs `getDocumentDiagnostics` after edits and returns any new TypeScript/ESLint/Python errors to the agent so it can self-correct.
   - Emits `Created` / `Updated` / `Checked` rows to the Action Log.
3. **`searchWorkspaceTool.ts` (`search_files`, `list_dir`)**
   - `list_dir`: lists files/subdirectories respecting `.gitignore` and `EXCLUDE_GLOB`.
   - `search_files`: searches text/regex across workspace files and returns `file:line: match`.
4. **`runCommandTool.ts` (`run_command`)**
   - Executes shell commands in the workspace root using `child_process.spawn` (or VS Code Shell Integration).
   - **Security Gate:** Always asks user confirmation via an inline chat **Approve / Deny** card before running commands (unless the user toggles "Auto-run safe read-only commands").
   - Captures exit code + stdout/stderr (capped at 8,000 chars) and streams output into an expandable terminal block in chat.
5. **`webSearchTool.ts` (`web_search`, `fetch_url`)**
   - `web_search`: Queries the web (zero-config DuckDuckGo search or optional Tavily/Brave/Serper API key in `SecretStorage`) and returns top results (`title`, `url`, `snippet`) for up-to-date docs, library APIs, and error solutions.
   - `fetch_url`: Downloads a webpage/documentation URL, converts HTML to clean readable text/Markdown (capped at 8,000 chars), and feeds it into the agent's reasoning loop.
   - Emits `Searched Web` / `Read URL` rows in the Action Log (with a privacy toggle in settings to enable/disable internet access).

---

## 1.3 Agent Orchestrator Loop (`src/agent/agentLoop.ts`)

- **Loop Flow:**
  1. Build system prompt + active tools + workspace context.
  2. Call `provider.streamChat(...)` with `tools`.
  3. If the model returns `toolCalls`:
     - Execute each tool (sequentially or in parallel for read-only tools).
     - Append `tool_result` messages to the working context.
     - Continue loop (up to `MAX_ITERATIONS = 15`, cancellable via `AbortSignal` / **■ Stop**).
  4. When the model returns a final text response with no tool calls, finalize the turn and persist to session history.

---

## 1.4 Live Execution Timeline & Full User Visibility

Every action the agent takes must be **immediately visible** in the chat UI so the user always knows what is happening:

- **Real-Time Status Banner:** Live indicator showing current phase (`Thinking...`, `Searching codebase...`, `Searching web...`, `Editing file...`, `Running command...`, `Waiting for approval...`).
- **Live Tool-Call Timeline Cards:** Each tool call renders immediately when started (`⏳ Running...`) and updates on completion (`✓ Done in 0.4s` or `✕ Failed`), with expandable parameters/output:
  - `Read` / `Search` / `Web Search` / `Read URL`
  - `Created` / `Updated` (with `+added / -removed` line counts) / `Checked` (diagnostics)
  - `Terminal` (live streaming stdout/stderr + exit code)
- **Clear Approval Prompts:** Whenever the agent needs permission (e.g., running a terminal command or applying a diff), show an unmistakable inline action card (**Approve / Deny** or **Accept / Discard**).

---

## 1.5 Verification Checklist

- [ ] Unit tests for `read_file`, `edit_file`, and path-traversal guard (`src/test/agentTools.test.ts`).
- [ ] Unit tests for `AgentLoop` with a mocked multi-turn tool-calling provider.
- [ ] Manual test: ask OmniCode AI *"Find where `OllamaOfflineError` is handled and add a unit test for it"* — verify it searches, reads, creates the test file, and runs `npm test`.
