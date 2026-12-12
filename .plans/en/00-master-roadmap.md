# OmniCode AI → Complete Antigravity Clone: Master Roadmap

> **Project:** OmniCode AI (`omnicode-ai`)
> **Developer:** Parag Dhali
> **Goal:** Evolve OmniCode AI from a multi-provider AI coding assistant into a **complete, production-grade Google Antigravity IDE clone** inside Visual Studio Code — featuring an autonomous multi-step tool-calling agent, Planning & Fast modes, Artifacts & live task checklists, hybrid vector RAG + symbol graph, inline `Ctrl+I` editing, MCP server support, and subagent orchestration.

---

## 1. Current Baseline (Already Implemented)

Before starting Phase 1, the following foundation is already built and verified in this repository:

- **Multi-Provider LLM Engine:** `OllamaProvider`, `OpenAICompatibleProvider` (OpenAI / OpenRouter / Groq / LM Studio), `AnthropicProvider`, and `GeminiProvider` with live model discovery and streaming cancellation (`AbortSignal`).
- **Secure Configuration:** VS Code `SecretStorage` API key manager and endpoint editor (`SettingsManager`).
- **Antigravity-Style Sidebar UI:** Topbar with Sessions Drawer (`☰`), `+ New` chat, per-workspace session persistence, composer card with `+` attach, `⚙` API manager, provider/model selectors, and compact **Agent Action Log** (`Read`, `Created`, `Updated`, `Checked`).
- **Context & Safety:** `Ctrl+L` multi-section code marking (`file:start-end`), drag & drop / `+` file & folder attachment, pre-modify `vscode.diff` preview, keyword RAG indexer, and `.md` rules/plans loader.
- **Core Workflows:** `Ctrl+Shift+I` code generation, `QuickFix` debugger assistant, and framework-aware unit test generator.

---

## 2. Target Antigravity Clone Architecture

```text
+------------------------------------------------------------------------+
|                  VS Code UI (Sidebar Webview + Editor)                 |
|  +------------------------------+  +--------------------------------+  |
|  | Antigravity Chat & Artifacts |  | Inline Ctrl+I + Multi-File Diff|  |
|  | (Planning/Fast, Steps, Logs) |  | (Accept/Reject Hunks, QuickFix)|  |
|  +--------------+---------------+  +---------------+----------------+  |
+-----------------|----------------------------------|-------------------+
                  | postMessage RPC                  | VS Code API
                  v                                  v
+------------------------------------------------------------------------+
|                    Agent Runtime & Orchestrator                        |
|  +------------------------------------------------------------------+  |
|  |  Multi-Step ReAct / Tool-Calling Loop (Planning & Fast Modes)    |  |
|  +--------+---------------------+----------------------+------------+  |
|           |                     |                      |               |
|  +--------v--------+   +--------v--------+   +---------v------------+  |
|  | Native Toolset  |   | Hybrid RAG +    |   | MCP Client &         |  |
|  | (FS, Search,    |   | LSP Symbol Graph|   | Subagent Manager     |  |
|  |  Terminal, Diff)|   | (.omnicode/)    |   | (Research/Review)    |  |
|  +-----------------+   +-----------------+   +----------------------+  |
+------------------------------------------------------------------------+
```

---

## 3. Step-by-Step Phase Index

| Phase | Document | Focus |
| :--- | :--- | :--- |
| **Phase 1** | [01-phase-agent-loop-and-tools.md](file:///d:/06_Dev-Projects/omnicode-ai/.plans/en/01-phase-agent-loop-and-tools.md) | Autonomous ReAct tool-calling loop, native FS/search/terminal tools, approval gates |
| **Phase 2** | [02-phase-planning-fast-modes-and-artifacts.md](file:///d:/06_Dev-Projects/omnicode-ai/.plans/en/02-phase-planning-fast-modes-and-artifacts.md) | Planning vs. Fast mode, live step checklists, interactive Artifacts (`Proceed` button) |
| **Phase 3** | [03-phase-deep-context-rag-and-symbols.md](file:///d:/06_Dev-Projects/omnicode-ai/.plans/en/03-phase-deep-context-rag-and-symbols.md) | Persistent hybrid embedding+BM25 RAG, LSP symbol graph, Skills & Slash Commands |
| **Phase 4** | [04-phase-inline-edit-and-terminal-agent.md](file:///d:/06_Dev-Projects/omnicode-ai/.plans/en/04-phase-inline-edit-and-terminal-agent.md) | Inline `Ctrl+I` editor widget, multi-file diff staging, safe terminal runner |
| **Phase 5** | [05-phase-mcp-subagents-and-polish.md](file:///d:/06_Dev-Projects/omnicode-ai/.plans/en/05-phase-mcp-subagents-and-polish.md) | MCP server integration, background subagents, E2E test suite & release packaging |
