# Changelog

## 0.0.1
- Multi-provider LLM engine (Ollama, OpenAI, Anthropic, Google Gemini, OpenRouter) with live model discovery and SecretStorage API key management.
- Autonomous ReAct `AgentLoop` with native tools (`read_file`, `write_file`, `edit_file`, `list_dir`, `search_files`, `web_search`, `fetch_url`, `run_command`, LSP symbol tools, `update_steps`, `write_artifact`, `delegate_subagent`).
- Antigravity-style sidebar chat with Sessions Drawer, `Fast` / `Planning` / `Ask` modes, Artifacts (`implementation_plan.md`, `task.md`, `walkthrough.md`), live execution timeline, `Ctrl+L` multi-section marking, and `+` / drag-and-drop file attachment.
- Persistent hybrid vector + BM25 RAG (`.omnicode/rag-index.json`), `.md` rules/skills loader, and `/` slash commands.
- Inline `Ctrl+I` editing with CodeLens Accept/Discard, multi-file Change Staging Bar (`Accept All` / `Reject All`), and policy-gated terminal runner.
- MCP stdio client (`.omnicode/mcp.json`) and background Subagents (`research`, `reviewer`, `tester`).
