# OmniCode AI

**OmniCode AI** is a Visual Studio Code (and Antigravity IDE) extension that connects to local **Ollama** models as well as cloud AI providers (**OpenAI**, **Anthropic**, **Google Gemini**, and **OpenRouter**) for code generation, context-aware debugging, and automated unit test generation.

## Features

- **Multi-Provider LLM Engine:** Switch between local Ollama (`http://localhost:11434`) and cloud APIs with real-time token streaming and mid-stream cancellation (**Stop** button).
- **Interactive Sidebar Chat:** Activity Bar panel (`OmniCode AI`) with provider/model selectors, active file & diagnostic error chips, and **Copy**, **Insert**, and **Apply Diff** actions on generated code blocks.
- **Code Generation & Diff Preview (`Ctrl+Shift+I` / `Cmd+Shift+I`):** Generates or refactors code at the cursor or selection and opens a side-by-side diff (`omnicode-diff://`) to review before applying.
- **Intelligent Debugging (`QuickFix` Lightbulb & Context Menu):** Reads active compiler/linter diagnostics from the VS Code Problems panel and streams root-cause explanations and fixes into the sidebar chat.
- **Automated Unit Testing:** Detects `vitest`, `jest`, `mocha`, `pytest`, `go-test`, or `junit` in the workspace and creates a runnable test file side-by-side.
- **Secure API Key Storage:** Cloud API keys are stored in VS Code `SecretStorage`, never in plain-text `settings.json`.

---

## Prerequisites

- **Node.js** (v18+ recommended) and **npm**
- **Visual Studio Code** `^1.85.0` (or **Antigravity IDE**)
- **Ollama** (optional, for local models): install from [ollama.com](https://ollama.com) and pull a coding model, for example:
  ```bash
  ollama pull qwen2.5-coder:7b
  ```

---

## How to Build

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Type-check and compile the extension:**
   ```bash
   npm run check-types
   npm run compile
   ```
   Or watch for changes during development:
   ```bash
   npm run watch
   ```

3. **Run unit tests:**
   ```bash
   npm test
   ```

4. **Build production bundle and package as `.vsix`:**
   ```bash
   npm run package
   npx vsce package --allow-missing-repository
   ```
   This outputs `omnicode-ai-0.0.1.vsix` in the project root.

---

## How to Install into VS Code

### Option 1: Install from `.vsix` (Recommended for daily use)

**Via VS Code / Antigravity IDE UI:**
1. Open the **Extensions** sidebar (`Ctrl+Shift+X` / `Cmd+Shift+X`).
2. Click the **`...` (Views and More Actions)** menu at the top-right of the Extensions panel.
3. Select **Install from VSIX...** and choose `omnicode-ai-0.0.1.vsix`.

**Via CLI:**
```bash
code --install-extension omnicode-ai-0.0.1.vsix
```

### Option 2: Run in Extension Development Host (For development)

1. Open this repository folder in VS Code or Antigravity IDE.
2. Press **`F5`** to launch a new **Extension Development Host** window with the extension loaded.

---

## Configuration & Commands

Open the Command Palette (`Ctrl+Shift+P` / `Cmd+Shift+P`) to access:

- `OmniCode AI: Open AI Assistant Sidebar`
- `OmniCode AI: Generate Code` (`Ctrl+Shift+I` / `Cmd+Shift+I`)
- `OmniCode AI: Explain & Debug`
- `OmniCode AI: Generate Unit Tests`
- `OmniCode AI: Select AI Model`
- `OmniCode AI: Configure Provider API Key`

### Extension Settings

| Setting | Default | Description |
| :--- | :--- | :--- |
| `omnicode.defaultProvider` | `"ollama"` | Active provider (`ollama`, `openai`, `anthropic`, `gemini`, `openrouter`) |
| `omnicode.ollamaBaseUrl` | `"http://localhost:11434"` | Local Ollama server URL |
| `omnicode.openaiBaseUrl` | `"https://api.openai.com/v1"` | OpenAI or OpenAI-compatible endpoint URL |
| `omnicode.defaultModel` | `"qwen2.5-coder:7b"` | Default model identifier for the active provider |
