# OmniCode AI — Antigravity Agent Rules

> **Project:** `omnicode-ai` (VS Code & Antigravity IDE Extension)
> **Developer:** Parag Dhali
> **Roadmap:** `.plans/en/00-master-roadmap.md` (English) | `.plans/bn/00-master-roadmap.md` (Bengali)

---

## 1. Architecture & Modularity

- **Follow the 4-Layer Architecture:**
  1. `src/core/` — Shared infrastructure (`ServiceRegistry`, `TypedEventBus`, `ExtensionLogger`, typed errors).
  2. `src/providers/` & `src/config/` — LLM adapters (`OllamaProvider`, `OpenAICompatibleProvider`, `AnthropicProvider`, `GeminiProvider`) and `SettingsManager`.
  3. `src/agent/`, `src/context/`, `src/mcp/`, `src/artifacts/`, `src/features/` — Domain logic, tools, RAG, LSP symbols, MCP, and editor features.
  4. `src/webview/` — Thin RPC bridge (`postMessage` ↔ `TypedEventBus`) and modular UI components.
- **No Monoliths:** Never place LLM API calls, filesystem traversal, or RAG indexing logic directly inside `extension.ts` or `ChatViewProvider`. Keep `extension.ts` limited to bootstrap and command registration.
- **One Responsibility per File:** Each agent tool (`src/agent/tools/`) and provider adapter must live in its own focused, unit-testable module.

---

## 2. TypeScript & Code Quality Standards

- **Strict Typing:** `tsconfig.json` uses `"strict": true`. Never introduce `any` or suppress type errors with `@ts-ignore` unless interfacing with an untyped browser global (such as `acquireVsCodeApi` in Webview JS).
- **Dynamic Model Discovery:** Never hardcode cloud or local model lists in providers. Always fetch active models dynamically from the provider's live API (`/api/tags`, `/v1/models`, `/v1beta/models`) with graceful offline/unauthenticated fallbacks.
- **Error Handling:** Use typed errors (`OllamaOfflineError`, `MissingApiKeyError`) and surface actionable VS Code notifications or inline chat error cards. Never swallow errors silently without logging or user feedback when an operation fails.
- **Clean Diffs:** Preserve existing comments, docstrings, and unrelated code when making targeted edits.

---

## 3. Security, Privacy & User Visibility

- **SecretStorage Only:** Store all cloud API keys (`openai`, `anthropic`, `gemini`, `openrouter`, search keys) exclusively in `vscode.ExtensionContext.secrets` (`SecretStorage`). Never write API keys to `settings.json`, workspace files, or logs.
- **Path Sandboxing:** All agent file tools (`read_file`, `write_file`, `edit_file`) must validate that resolved paths stay inside the active workspace root. Reject path-traversal attempts (`..`).
- **Pre-Modify Visibility:** Modifying an existing workspace file must open a `vscode.diff` review or present explicit **Accept / Discard** controls unless the user explicitly enables auto-apply.
- **Live Execution Transparency:** Always emit clear, real-time action status (`Read`, `Created`, `Updated`, `Checked`, `Searched Web`, `Terminal`) so the user can see every step the agent performs.

---

## 4. Webview & UI Rules

- **Strict CSP:** Maintain a strict `Content-Security-Policy` with cryptographic nonces in `ChatViewProvider.getHtmlForWebview`. Never load external CDN scripts or inline `<script>` tags without a nonce.
- **VS Code Theme Variables:** Style all UI elements using `--vscode-*` CSS variables so Dark, Light, and High-Contrast themes render cleanly (including `<select>` and `<option>` dropdowns).

---

## 5. Verification & Packaging Gate

After **any** TypeScript, Webview, or manifest (`package.json`) change, always run and verify:

1. `npm run check-types` (`tsc --noEmit`) — must pass with 0 errors.
2. `npm test` (`vitest run`) — all unit tests must pass; add unit tests for any new provider, tool, or context module.
3. `npm run package` (`node esbuild.js --production`) — must bundle cleanly.
4. When packaging for distribution: `npx vsce package --allow-missing-repository`.

Never report tests or builds as passing unless you executed them after your final edit and observed all checks pass.
