# Phase 2: Planning Mode, Fast Mode, Live Checklists & Artifacts

> **Objective:** Replicate Antigravity IDE's structured workflow — letting users switch between **Planning Mode** (architect first, review plan, then execute) and **Fast Mode** (immediate execution), with live progress checklists and interactive Markdown Artifacts.

---

## 2.1 Mode Switcher (`Planning` vs. `Fast` vs. `Ask`)

Add a compact mode selector pill in the composer footer (`src/webview/chatViewProvider.ts` & `chat.js`):

- **Planning Mode:**
  - Agent researches the codebase using read-only tools (`list_dir`, `search_files`, `read_file`).
  - Generates an `implementation_plan.md` artifact and **pauses** for user review.
  - Displays an interactive **Plan Card** in chat with **`Proceed`** and **`Edit Plan`** buttons.
  - Only after clicking **Proceed** does the agent enter execution and run `edit_file` / `write_file` / `run_command`.
- **Fast Mode:**
  - Skips the plan approval gate and executes tools immediately for quick edits and bug fixes.
- **Ask Mode:**
  - Read-only mode: disables write/command tools so users can safely ask questions about the codebase.

---

## 2.2 Artifacts System (`src/artifacts/artifactManager.ts`)

Store session artifacts in `.omnicode/artifacts/<session-id>/` (ignored by `.gitignore` by default):

1. **`implementation_plan.md`:** Architecture, proposed file changes, and verification steps.
2. **`task.md`:** Persistent task checklist updated throughout execution.
3. **`walkthrough.md`:** Post-task summary of files changed, tests run, and results observed.

### Webview Artifact Cards
- Render created/updated artifacts as clickable cards in chat (e.g. `📄 implementation_plan.md — Click to open in Editor`).
- Clicking **Open** opens the `.md` file in a VS Code editor tab with Markdown preview.
- Clicking **Proceed** sends `{ type: 'approvePlan', sessionId }` to resume the paused `AgentLoop`.

---

## 2.3 Live Step Checklist & Focus Indicator

Implement Antigravity-style live progress UI in the chat window:

- **`update_steps` Tool / Event:**
  - Renders a collapsible **Task Progress** bar pinned above the messages (or inline) showing `pending` (`○`), `in_progress` (`◉`), `done` (`✓`), and `failed` (`✕`) steps.
- **`update_focus` Indicator:**
  - Shows a subtle live status line while streaming/working (e.g., *"Searching workspace for auth handlers..."*, *"Running unit tests..."*).

---

## 2.4 Verification Checklist

- [ ] Unit tests for `ArtifactManager` (create, update, list per session).
- [ ] Switching between `Planning`, `Fast`, and `Ask` updates available tools and system instructions.
- [ ] Manual test: in `Planning` mode, agent produces `implementation_plan.md` and waits until **Proceed** is clicked before modifying files.
