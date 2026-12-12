# Phase 3: Semantic Vector RAG, LSP Symbol Graph & Skills/Slash Commands

> **Objective:** Upgrade codebase intelligence from keyword matching to **hybrid semantic + BM25 RAG**, **VS Code Language Server symbol resolution**, and **Antigravity Skills, Rules & Slash Commands**.

---

## 3.1 Persistent Hybrid Vector + BM25 RAG (`src/context/ragPipeline.ts`)

Upgrade the current in-memory keyword RAG to a persistent, hybrid engine:

1. **Embedding Support (`src/context/embedder.ts`):**
   - **Local Ollama Embeddings:** Call `POST ${ollamaBaseUrl}/api/embeddings` using installed embedding models (auto-detect `nomic-embed-text`, `qwen3-embedding`, `mxbai-embed-large`).
   - **Cloud Embeddings:** Optional OpenAI `text-embedding-3-small` or Gemini `text-embedding-004` when configured.
   - **Zero-Config Fallback:** If no embedding model is available, fall back seamlessly to BM25 + identifier-weighted scoring.
2. **Disk Persistence (`.omnicode/rag-index.json`):**
   - Store file content hashes (SHA-256) + chunk vectors so unchanged files are not re-embedded on restart.
   - Add command **`OmniCode AI: View RAG Index`** to inspect indexed files, chunk counts, and embedding status.
3. **Hybrid Scoring:**
   - Combine cosine similarity (weight `0.7`) + BM25 keyword score (weight `0.3`) with Reciprocal Rank Fusion (RRF).

---

## 3.2 LSP Symbol Graph (`src/context/symbolResolver.ts`)

Leverage VS Code's built-in Language Server Protocol commands so the agent understands code structure without reading entire files:

- `vscode.executeDocumentSymbolProvider` → extract functions, classes, interfaces, and methods in a file.
- `vscode.executeDefinitionProvider` → jump to the exact definition of a symbol under the cursor or in a `Ctrl+L` selection.
- `vscode.executeReferenceProvider` → find all callers/usages before refactoring a function signature.
- Expose as agent tools: `get_file_symbols`, `find_definition`, `find_references`.

---

## 3.3 Rules, Skills & Slash Commands

1. **Workspace Rules & Skills Loader (`src/context/skillsManager.ts`):**
   - Load `.omnicode/rules/*.md` (always-on project rules).
   - Discover `.omnicode/skills/<name>/SKILL.md` (on-demand domain instructions matched by description or invoked via `@skill:name`).
2. **Slash Commands in Chat Input (`/` autocomplete menu in `chat.js`):**
   - `/plan` — Switch to Planning Mode and draft `implementation_plan.md`.
   - `/fix` — Collect all workspace diagnostics and propose fixes.
   - `/test` — Generate unit tests for the active file/selection.
   - `/compact` — Summarize older chat history to free context window tokens.
   - `/clear` — Start a fresh session.

---

## 3.4 Verification Checklist

- [ ] Unit tests for cosine similarity, RRF hybrid ranking, and SHA-256 incremental cache invalidation.
- [ ] Typing `/` in the chat box shows an interactive slash-command autocomplete popup.
- [ ] `OmniCode AI: View RAG Index` opens a summary view of indexed files and chunks.
