# OmniCode AI → Complete Antigravity Clone: Master Architecture & Roadmap

> **Project:** OmniCode AI (`omnicode-ai`)
> **Developer:** Parag Dhali
> **Goal:** Evolve OmniCode AI into a **large-scale, modular, enterprise-grade Google Antigravity IDE clone** inside Visual Studio Code — built with clean layered boundaries, a typed Event Bus, a native tool-calling Agent Runtime, Planning/Fast modes, Artifacts, Hybrid RAG + LSP Symbol Graph, Web Research, Inline `Ctrl+I` editing, MCP servers, and Subagents.

---

## 1. Architectural Analysis & Modular Design Principles

To scale cleanly without turning `extension.ts` or `chatViewProvider.ts` into monoliths, the codebase follows a **strict 4-layer modular architecture**:

1. **Thin UI / Transport Layer (`src/webview/`):**
   - `ChatViewProvider` acts **only** as an RPC bridge (`postMessage` ↔ `TypedEventBus`). Zero LLM, filesystem, or RAG logic lives in the Webview host.
   - Frontend Webview UI (`src/webview/ui/`) is modularized into independent TypeScript components (`ActionTimeline`, `ArtifactCard`, `Composer`, `SessionsDrawer`, `DiffStagingBar`) bundled with `esbuild`.
2. **Application & Feature Services (`src/features/`, `src/artifacts/`):**
   - Independent, testable workflows: `InlineEditController`, `ChangeStagingManager`, `DebuggerAssistant`, `TestGenerator`, `ArtifactManager`.
3. **Agent Runtime & Context Engine (`src/agent/`, `src/context/`, `src/mcp/`):**
   - `AgentLoop` orchestrates multi-step reasoning, tool execution, approval gates, and token-budget compaction.
   - `ToolRegistry` dynamically registers built-in tools (`FS`, `Search`, `Web`, `Terminal`, `LSP Symbols`) alongside external `MCP` tools.
4. **Core Infrastructure & Providers (`src/core/`, `src/providers/`, `src/config/`):**
   - `ServiceRegistry` (dependency injection), `TypedEventBus` (live timeline & UI updates), `ExtensionLogger` (VS Code `OutputChannel`), `SecretStorage` key manager, and unified `LLMProvider` adapters with retry/rate-limit handling.

---

## 2. Target Large-Scale Directory Structure

```text
omnicode-ai/
├── src/
│   ├── extension.ts                     # Minimal bootstrap: wires ServiceRegistry & commands
│   ├── core/
│   │   ├── serviceRegistry.ts           # Dependency injection container
│   │   ├── eventBus.ts                  # Typed pub/sub for live timeline, steps & focus
│   │   ├── logger.ts                    # Structured OutputChannel logger
│   │   └── errors.ts                    # Typed error hierarchy (Offline, Auth, Tool, Abort)
│   ├── config/
│   │   └── settingsManager.ts           # SecretStorage API keys + workspace/global settings
│   ├── providers/
│   │   ├── baseProvider.ts              # Unified LLM + ToolCall + Embedding interfaces
│   │   ├── capabilityMatrix.ts          # Model capabilities (tools, vision, context window)
│   │   ├── ollamaProvider.ts            # Local Ollama chat, tools & embeddings
│   │   ├── cloudProvider.ts             # OpenAI-compat, Anthropic & Gemini adapters
│   │   └── providerRouter.ts            # Routing, retries & fallback handling
│   ├── agent/
│   │   ├── agentLoop.ts                 # Multi-step ReAct loop (Planning / Fast / Ask)
│   │   ├── toolRegistry.ts              # Unified registry for native + MCP tools
│   │   ├── approvalGate.ts              # User confirmation for Terminal & Diff edits
│   │   ├── contextCompactor.ts          # Summarizes long histories to fit token limits
│   │   ├── subagentManager.ts           # Isolated background subagents (research/review)
│   │   └── tools/                       # One module per tool (read, write, edit, search, web, cmd)
│   ├── context/
│   │   ├── ragPipeline.ts               # Persistent hybrid vector + BM25 RAG
│   │   ├── embedder.ts                  # Ollama / Cloud embedding generator
│   │   ├── symbolResolver.ts            # VS Code LSP symbols, definitions & references
│   │   ├── skillsManager.ts             # .omnicode/rules/*.md & SKILL.md loader
│   │   ├── editorContext.ts             # Active file & selection snapshot
│   │   └── diagnosticsReader.ts         # VS Code Problems panel reader
│   ├── artifacts/
│   │   └── artifactManager.ts           # implementation_plan.md, task.md, walkthrough.md
│   ├── features/
│   │   ├── codeGenerator.ts             # DiffContentProvider & Ctrl+Shift+I
│   │   ├── inlineEditController.ts      # Ctrl+I in-editor streaming diff widget
│   │   ├── changeStagingManager.ts      # Multi-file change queue (Accept/Reject All)
│   │   ├── debuggerAssistant.ts         # QuickFix lightbulb & diagnostics fixer
│   │   └── testGenerator.ts             # Framework-aware unit test suite generator
│   ├── mcp/
│   │   ├── mcpManager.ts                # stdio/SSE client for .omnicode/mcp.json
│   │   └── mcpToolAdapter.ts            # Bridges MCP tools into ToolRegistry
│   └── webview/
│       ├── chatViewProvider.ts          # Thin WebviewViewProvider ↔ EventBus bridge
│       └── ui/                          # Modular Webview TypeScript components (esbuild)
├── .omnicode/                           # Per-workspace runtime data (gitignored)
│   ├── rag-index.json                   # Persistent SHA-256 + vector RAG cache
│   ├── artifacts/<session-id>/          # Plans, task checklists & walkthroughs
│   ├── rules/*.md                       # Always-on project rules
│   ├── skills/<name>/SKILL.md           # On-demand domain skills
│   └── mcp.json                         # External MCP server definitions
└── src/test/                            # Unit (Vitest) + E2E (@vscode/test-electron)
```

---

## 3. Arranged Step-by-Step Execution Plan

### Stage 0: Modular Foundation Refactor (Pre-Phase 1)
- Extract `src/core/eventBus.ts`, `src/core/serviceRegistry.ts`, and `src/core/logger.ts`.
- Refactor `ChatViewProvider` into a thin EventBus-driven bridge and split Webview scripts into `src/webview/ui/` compiled via `esbuild.js`.

### Stages 1–5: Detailed Phase Documents

| Stage | Document | Modules Owned | Key Deliverables |
| :--- | :--- | :--- | :--- |
| **Phase 1** | [01-phase-agent-loop-and-tools.md](./01-phase-agent-loop-and-tools.md) | `src/agent/`, `src/providers/` | Tool-calling adapters, native FS/Search/Web/Terminal tools, ReAct `AgentLoop`, live execution timeline |
| **Phase 2** | [02-phase-planning-fast-modes-and-artifacts.md](./02-phase-planning-fast-modes-and-artifacts.md) | `src/artifacts/`, `src/webview/ui/` | **Planning / Fast / Ask** modes, `implementation_plan.md` / `task.md` / `walkthrough.md`, live step checklists |
| **Phase 3** | [03-phase-deep-context-rag-and-symbols.md](./03-phase-deep-context-rag-and-symbols.md) | `src/context/` | Persistent hybrid vector+BM25 RAG, LSP symbol graph, Rules/Skills loader, `/` slash commands |
| **Phase 4** | [04-phase-inline-edit-and-terminal-agent.md](./04-phase-inline-edit-and-terminal-agent.md) | `src/features/`, `src/agent/` | Inline `Ctrl+I` editor diff widget, multi-file staging bar (**Accept/Reject All**), safe terminal runner |
| **Phase 5** | [05-phase-mcp-subagents-and-polish.md](./05-phase-mcp-subagents-and-polish.md) | `src/mcp/`, `src/test/` | MCP client (`stdio`/`SSE`), background subagents, Vitest + `@vscode/test-electron` suite, Marketplace release |
