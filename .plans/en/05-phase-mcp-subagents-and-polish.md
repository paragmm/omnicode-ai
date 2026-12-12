# Phase 5: MCP Server Client, Subagents, Testing & Marketplace Release

> **Objective:** Add **Model Context Protocol (MCP)** tool extensibility, **background subagents**, comprehensive automated tests, and prepare **OmniCode AI** for VS Code Marketplace & Open VSX publishing.

---

## 5.1 Model Context Protocol (MCP) Client (`src/mcp/mcpManager.ts`)

Allow OmniCode AI to connect to any external MCP server (GitHub, Postgres, Playwright, Context7, etc.):

1. **Dependencies:** Install `@modelcontextprotocol/sdk`.
2. **Configuration (`.omnicode/mcp.json` or global VS Code settings):**
   ```json
   {
     "mcpServers": {
       "filesystem": {
         "command": "npx",
         "args": ["-y", "@modelcontextprotocol/server-filesystem", "."]
       }
     }
   }
   ```
3. **Dynamic Tool Registration:**
   - On startup (and when `mcp.json` changes), connect to configured `stdio` or `SSE` MCP servers, call `listTools()`, and register their tools into `AgentLoop` alongside native tools.
   - Add an **MCP Status** indicator in the chat header showing connected servers and tool counts.

---

## 5.2 Background Subagents (`src/agent/subagentManager.ts`)

Enable the main coordinator agent to delegate specialized work without cluttering the primary context window:

- **Built-in Subagent Roles:**
  - `research`: Read-only codebase & docs explorer (uses fast/cheap model).
  - `reviewer`: Senior code reviewer checking diffs for bugs, edge cases, and security issues.
  - `tester`: Generates and runs unit tests via `run_command`.
- **UI Visibility:** Show active subagent cards in chat with live status (`Working...` → `Completed`) and expandable summary.

---

## 5.3 Testing, Quality & Marketplace Release

1. **Automated Test Suite:**
   - Unit tests (`vitest`) for `AgentLoop`, `RagPipeline`, `ArtifactManager`, `McpManager`, `OllamaProvider`, and `CloudProvider` (mocked HTTP/streams).
   - VS Code Extension Host integration tests (`@vscode/test-electron`) verifying command registration, Webview messaging, `vscode.diff`, and `CodeActionProvider`.
2. **Marketplace Readiness:**
   - Add `LICENSE` (MIT) and `CHANGELOG.md` in project root.
   - Add `"repository"` and `"keywords"` in `package.json` to eliminate `vsce` warnings.
   - Configure GitHub Actions workflow (`.github/workflows/release.yml`) to run `check-types`, `test`, `package`, and `vsce package` on every tag.

---

## 5.4 Final Release Checklist

- [ ] Zero TypeScript errors (`npm run check-types`), 100% passing unit & integration tests.
- [ ] `npx vsce package` completes with 0 warnings.
- [ ] Verified in both **VS Code** and **Google Antigravity IDE** with local Ollama and cloud APIs.
