# OmniCode AI

**Developer:** Parag Dhali

**OmniCode AI** is a Visual Studio Code and Antigravity IDE extension that connects to local **Ollama** models as well as cloud AI providers (**OpenAI**, **Anthropic**, **Google Gemini**, and **OpenRouter**) for agentic file generation, context-aware debugging, RAG-powered codebase understanding, and automated unit testing.

---

## Complete Features

- **Multi-Provider LLM Engine & API Manager:**
  - Switch between **Ollama** (local `http://localhost:11434`), **OpenAI**, **Anthropic**, **Google Gemini**, and **OpenRouter** with real-time token streaming and mid-stream cancellation (**■ Stop**).
  - Click the **`⚙`** button in the chat composer (or run `OmniCode AI: Configure Provider API Key`) to **add, update, or remove API keys** (stored securely in VS Code `SecretStorage`) and modify **Ollama / OpenAI-compatible base URLs**.
- **Antigravity-Style Chat & Multi-Session History:**
  - Sleek sidebar chat with a **Sessions Drawer (`☰`)**, **`+ New`** chat session button, and per-workspace session persistence.
  - Structured **Agent Action Log** (`Read`, `Created`, `Updated`, `Checked`) showing every file read, created, updated, or checked for diagnostics.
- **`Ctrl+L` (`Cmd+L`) Multi-Section Code Marking:**
  - Select one or multiple code sections across files and press `Ctrl+L` to insert `file:start-end` references into the chat box and attach those exact code blocks.
- **File & Folder Attachment (`+` Button & Drag/Drop):**
  - Click **`+`** in the composer footer to attach any files or folders (or `Shift+Drag` from VS Code Explorer / drag from your OS file manager).
- **Pre-Modify Diff Visibility & File Creation:**
  - Creating a new file writes it to the workspace and runs automatic diagnostics (`Errors / Warnings`).
  - Modifying an existing file opens a **side-by-side `vscode.diff` preview** (`Accept Changes` / `Discard`) so you see every change before it is applied.
- **Automatic Project RAG & Markdown Rules/Plans:**
  - Automatically indexes workspace source files on startup and updates on file save (`onDidSaveTextDocument`), retrieving relevant chunks for each prompt.
  - Automatically reads `.plans/**/*.md`, `*plan*.md`, `*rule*.md`, `*instruction*.md`, `CLAUDE.md`, `AGENTS.md`, and `.cursorrules` and follows them.
- **Inline Code Generation (`Ctrl+Shift+I` / `Cmd+Shift+I`):**
  - Generates or refactors code at the cursor/selection with a side-by-side diff preview.
- **Intelligent Debugging (`QuickFix` Lightbulb & Context Menu):**
  - Reads compiler/linter diagnostics from the VS Code Problems panel and streams root-cause explanations and fixes into chat.
- **Automated Unit Testing:**
  - Detects `vitest`, `jest`, `mocha`, `pytest`, `go-test`, or `junit` and generates a runnable test file side-by-side.

---

## How to Use

1. **Open OmniCode AI:** Click the **OmniCode AI** icon in the Activity Bar (you can drag **OmniCode Chat** into the right Secondary Side Bar tab strip to keep it open alongside the File Explorer).
2. **Select Provider & Model:** Use the **Provider** and **Model** dropdowns in the bottom composer bar. Click **`⚙`** to add/update cloud API keys or change your Ollama/OpenAI URL.
3. **Mark Code (`Ctrl+L`):** Highlight any code in the editor and press `Ctrl+L` to insert `filename:start-end` into your prompt. Repeat across multiple sections or files.
4. **Attach Files/Folders:** Click **`+`** in the composer footer (or `Shift+Drag` from Explorer) to attach files or folders.
5. **Manage Sessions:** Click **`+ New`** for a new chat session in the same project, or **`☰`** to switch/delete previous sessions.
6. **Editor Actions:** Right-click selected code for **Generate Code** (`Ctrl+Shift+I`), **Explain & Debug**, or **Generate Unit Tests**, or click the **QuickFix** lightbulb on any error squiggle.

---

## How to Install

### Option 1: Install from `.vsix` (Recommended)
1. Open the **Extensions** sidebar (`Ctrl+Shift+X` / `Cmd+Shift+X`).
2. Click **`...` (Views and More Actions)** → **Install from VSIX...** and select `omnicode-ai-0.0.1.vsix`.

Or via CLI:
```bash
code --install-extension omnicode-ai-0.0.1.vsix
```

### Option 2: Run from Source
1. Open this repository in VS Code or Antigravity IDE.
2. Run `npm install`, then press **`F5`** to launch the Extension Development Host.

---

## How to Build from Source

```bash
npm install
npm run check-types
npm run test
npm run package
npx vsce package --allow-missing-repository
```

---

## Extension Settings

| Setting | Default | Description |
| :--- | :--- | :--- |
| `omnicode.defaultProvider` | `"ollama"` | Active provider (`ollama`, `openai`, `anthropic`, `gemini`, `openrouter`) |
| `omnicode.ollamaBaseUrl` | `"http://localhost:11434"` | Local Ollama server URL |
| `omnicode.openaiBaseUrl` | `"https://api.openai.com/v1"` | OpenAI or OpenAI-compatible endpoint URL |
| `omnicode.defaultModel` | `"qwen2.5-coder:7b"` | Default model identifier for the active provider |
