# Phase 4: Inline Edit (`Ctrl+I`), Multi-File Diff Staging & Terminal Agent

> **Objective:** Deliver Antigravity IDE's fast in-editor editing experience (`Ctrl+I` / `Cmd+I`), multi-file change review bar, and safe interactive terminal execution.

---

## 4.1 Inline Prompt & Streaming Diff (`Ctrl+I` / `Cmd+I`)

Upgrade `src/features/codeGenerator.ts` from a basic `showInputBox` to a rich in-editor editing flow:

1. **Inline Prompt Trigger (`omnicode.inlineEdit` bound to `Ctrl+I` / `Cmd+I`):**
   - Uses VS Code's `CommentController` (or QuickInput with model/mode indicator) anchored directly at the selected lines in the active editor.
2. **Visual Diff Decorations (`src/features/inlineDiffDecorator.ts`):**
   - Highlight deleted lines in soft red (`rgba(255, 80, 80, 0.18)`) and newly inserted lines in soft green (`rgba(80, 200, 120, 0.18)`).
   - Provide **Accept (`Ctrl+Enter`)** and **Reject (`Escape`)** CodeLens actions directly above the modified block.

---

## 4.2 Multi-File Change Staging Bar

When the agent modifies multiple files in a single task:

1. **Change Queue (`src/features/changeStagingManager.ts`):**
   - Track all pending/modified files in the current session (`created`, `modified`, `deleted`).
2. **Review Bar in Chat UI:**
   - Display a sticky **"N files changed"** summary card above the composer with:
     - Per-file status (`+42 -12`), click to open `vscode.diff`.
     - **`Accept All`** / **`Reject All`** / **`Review Next`** buttons.

---

## 4.3 Safe Terminal Command Runner (`src/agent/terminalRunner.ts`)

1. **Approval & Security Policy:**
   - Configurable setting `omnicode.terminalApproval`: `"ask"` (default), `"safe-readonly"`, or `"auto"`.
   - Maintain a blocklist for destructive commands (`rm -rf /`, `format`, `del /s /q`, etc.) that always require explicit confirmation.
2. **Live Output Streaming:**
   - Stream stdout/stderr chunks in real time into a collapsible terminal card inside the chat message, with a **Kill Process** button.

---

## 4.4 Verification Checklist

- [ ] `Ctrl+I` opens inline prompt at cursor, applies highlighted diff, and supports Accept/Reject CodeLens.
- [ ] Multi-file edits populate the staging card with accurate line delta counts and working diff links.
- [ ] Terminal runner enforces approval prompts and kills running child processes cleanly on **Kill** / **Stop**.
