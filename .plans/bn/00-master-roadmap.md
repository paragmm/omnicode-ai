# OmniCode AI → সম্পূর্ণ Antigravity ক্লোন: মাস্টার আর্কিটেকচার ও রোডম্যাপ

> **প্রজেক্ট:** OmniCode AI (`omnicode-ai`)
> **ডেভেলপার:** Parag Dhali
> **লক্ষ্য:** OmniCode AI-কে একটি **বৃহৎ-স্কেল, মডুলার ও প্রোডাকশন-গ্রেড Google Antigravity IDE ক্লোনে** রূপান্তর করা — যেখানে থাকবে পরিচ্ছন্ন লেয়ার্ড আর্কিটেকচার, টাইপড Event Bus, টুল-কলিং এজেন্ট রানটাইম, Planning/Fast মোড, Artifacts, হাইব্রিড RAG + LSP সিম্বল গ্রাফ, ওয়েব রিসার্চ, ইনলাইন `Ctrl+I` এডিটিং, MCP সার্ভার এবং সাব-এজেন্ট।

---

## ১. আর্কিটেকচার বিশ্লেষণ ও মডুলার ডিজাইন নীতি

`extension.ts` বা `chatViewProvider.ts` যেন বিশাল একক ফাইলে পরিণত না হয়, সেজন্য পুরো অ্যাপ্লিকেশনটিকে **৪টি পরিচ্ছন্ন মডুলার লেয়ারে** সাজানো হয়েছে:

1. **থিন UI / ট্রান্সপোর্ট লেয়ার (`src/webview/`):**
   - `ChatViewProvider` শুধু একটি RPC ব্রিজ (`postMessage` ↔ `TypedEventBus`) হিসেবে কাজ করবে। এখানে কোনো LLM, ফাইল বা RAG লজিক থাকবে না।
   - ফ্রন্টএন্ড UI (`src/webview/ui/`) আলাদা টাইপস্ক্রিপ্ট কম্পোনেন্টে ভাগ করা হবে (`ActionTimeline`, `ArtifactCard`, `Composer`, `SessionsDrawer`, `DiffStagingBar`) এবং `esbuild` দিয়ে বান্ডেল হবে।
2. **অ্যাপ্লিকেশন ও ফিচার সার্ভিস (`src/features/`, `src/artifacts/`):**
   - আলাদাভাবে টেস্টযোগ্য ওয়ার্কফ্লো: `InlineEditController`, `ChangeStagingManager`, `DebuggerAssistant`, `TestGenerator`, `ArtifactManager`।
3. **এজেন্ট রানটাইম ও কনটেক্সট ইঞ্জিন (`src/agent/`, `src/context/`, `src/mcp/`):**
   - `AgentLoop` মাল্টি-স্টেপ রিজনিং, টুল এক্সিকিউশন, অনুমোদন গেট এবং টোকেন-বাজেট কম্প্যাকশন নিয়ন্ত্রণ করবে।
   - `ToolRegistry` বিল্ট-ইন টুল (`FS`, `Search`, `Web`, `Terminal`, `LSP Symbols`) এবং এক্সটার্নাল `MCP` টুলগুলোকে একসাথে রেজিস্টার করবে।
4. **কোর ইনফ্রাস্ট্রাকচার ও প্রোভাইডার (`src/core/`, `src/providers/`, `src/config/`):**
   - `ServiceRegistry` (ডিপেনডেন্সি ইনজেকশন), `TypedEventBus` (লাইভ টাইমলাইন ও UI আপডেট), `ExtensionLogger` (VS Code `OutputChannel`), `SecretStorage` কী ম্যানেজার এবং রিট্রাই-সক্ষম `LLMProvider` অ্যাডাপ্টার।

---

## ২. বৃহৎ-স্কেল মডুলার ডিরেক্টরি স্ট্রাকচার

```text
omnicode-ai/
├── src/
│   ├── extension.ts                     # মিনিমাল বুটস্ট্র্যাপ: ServiceRegistry ও কমান্ড রেজিস্ট্রেশন
│   ├── core/
│   │   ├── serviceRegistry.ts           # ডিপেনডেন্সি ইনজেকশন কন্টেইনার
│   │   ├── eventBus.ts                  # লাইভ টাইমলাইন, স্টেপস ও ফোকাসের জন্য টাইপড pub/sub
│   │   ├── logger.ts                    # স্ট্রাকচার্ড OutputChannel লগার
│   │   └── errors.ts                    # টাইপড এরর হায়ারার্কি (Offline, Auth, Tool, Abort)
│   ├── config/
│   │   └── settingsManager.ts           # SecretStorage API কী + সেটিংস ম্যানেজার
│   ├── providers/
│   │   ├── baseProvider.ts              # ইউনিফাইড LLM + ToolCall + Embedding ইন্টারফেস
│   │   ├── capabilityMatrix.ts          # মডেল ক্যাপাবিলিটি (tools, vision, context window)
│   │   ├── ollamaProvider.ts            # লোকাল Ollama চ্যাট, টুলস ও এমবেডিং
│   │   ├── cloudProvider.ts             # OpenAI-compat, Anthropic ও Gemini অ্যাডাপ্টার
│   │   └── providerRouter.ts            # রাউটিং, রিট্রাই ও ফলব্যাক হ্যান্ডলিং
│   ├── agent/
│   │   ├── agentLoop.ts                 # মাল্টি-স্টেপ ReAct লুপ (Planning / Fast / Ask)
│   │   ├── toolRegistry.ts              # নেটিভ + MCP টুলের ইউনিফাইড রেজিস্ট্রি
│   │   ├── approvalGate.ts              # টার্মিনাল ও ডিফ এডিটের জন্য ইউজার অনুমোদন
│   │   ├── contextCompactor.ts          # বড় হিস্টোরি সংক্ষেপ করে টোকেন বাঁচানো
│   │   ├── subagentManager.ts           # ব্যাকগ্রাউন্ড সাব-এজেন্ট (research/review)
│   │   └── tools/                       # প্রতিটি টুলের জন্য আলাদা ফাইল (read, write, edit, search, web, cmd)
│   ├── context/
│   │   ├── ragPipeline.ts               # পারসিস্টেন্ট হাইব্রিড ভেক্টর + BM25 RAG
│   │   ├── embedder.ts                  # Ollama / Cloud এমবেডিং জেনারেটর
│   │   ├── symbolResolver.ts            # VS Code LSP সিম্বল, ডেফিনিশন ও রেফারেন্স
│   │   ├── skillsManager.ts             # .omnicode/rules/*.md ও SKILL.md লোডার
│   │   ├── editorContext.ts             # অ্যাক্টিভ ফাইল ও সিলেকশন স্ন্যাপশট
│   │   └── diagnosticsReader.ts         # VS Code Problems প্যানেল রিডার
│   ├── artifacts/
│   │   └── artifactManager.ts           # implementation_plan.md, task.md, walkthrough.md
│   ├── features/
│   │   ├── codeGenerator.ts             # DiffContentProvider ও Ctrl+Shift+I
│   │   ├── inlineEditController.ts      # Ctrl+I ইন-এডিটর স্ট্রিমিং ডিফ উইজেট
│   │   ├── changeStagingManager.ts      # মাল্টি-ফাইল চেঞ্জ কিউ (Accept/Reject All)
│   │   ├── debuggerAssistant.ts         # QuickFix লাইটবাল্ব ও এরর ফিক্সার
│   │   └── testGenerator.ts             # ফ্রেমওয়ার্ক-ভিত্তিক ইউনিট টেস্ট জেনারেটর
│   ├── mcp/
│   │   ├── mcpManager.ts                # .omnicode/mcp.json-এর জন্য stdio/SSE ক্লায়েন্ট
│   │   └── mcpToolAdapter.ts            # MCP টুলগুলোকে ToolRegistry-তে যুক্ত করা
│   └── webview/
│       ├── chatViewProvider.ts          # থিন WebviewViewProvider ↔ EventBus ব্রিজ
│       └── ui/                          # মডুলার Webview টাইপস্ক্রিপ্ট কম্পোনেন্ট (esbuild)
├── .omnicode/                           # ওয়ার্কস্পেস-ভিত্তিক রানটাইম ডেটা (gitignored)
│   ├── rag-index.json                   # পারসিস্টেন্ট SHA-256 + ভেক্টর RAG ক্যাশ
│   ├── artifacts/<session-id>/          # প্ল্যান, টাস্ক চেকলিস্ট ও ওয়াকথ্রু
│   ├── rules/*.md                       # সবসময় চালু থাকা প্রজেক্ট রুলস
│   ├── skills/<name>/SKILL.md           # প্রয়োজন অনুযায়ী ডোমেইন স্কিলস
│   └── mcp.json                         # এক্সটার্নাল MCP সার্ভার কনফিগারেশন
└── src/test/                            # ইউনিট (Vitest) + E2E (@vscode/test-electron)
```

---

## ৩. সুবিন্যস্ত ধাপে ধাপে ডেভেলপমেন্ট রোডম্যাপ

### Stage 0: মডুলার ফাউন্ডেশন রিফ্যাক্টর (Phase 1-এর আগে)
- `src/core/eventBus.ts`, `src/core/serviceRegistry.ts` এবং `src/core/logger.ts` তৈরি করা।
- `ChatViewProvider`-কে থিন EventBus ব্রিজে রূপান্তর করা এবং Webview স্ক্রিপ্টগুলোকে `src/webview/ui/`-তে আলাদা কম্পোনেন্টে ভাগ করা।

### Stages 1–5: বিস্তারিত ধাপসমূহ

| ধাপ | ফাইল | মূল মডিউল | প্রধান আউটপুট |
| :--- | :--- | :--- | :--- |
| **Phase 1** | [01-phase-agent-loop-and-tools.md](./01-phase-agent-loop-and-tools.md) | `src/agent/`, `src/providers/` | টুল-কলিং অ্যাডাপ্টার, নেটিভ FS/সার্চ/ওয়েব/টার্মিনাল টুলস, ReAct `AgentLoop`, লাইভ এক্সিকিউশন টাইমলাইন |
| **Phase 2** | [02-phase-planning-fast-modes-and-artifacts.md](./02-phase-planning-fast-modes-and-artifacts.md) | `src/artifacts/`, `src/webview/ui/` | **Planning / Fast / Ask** মোড, `implementation_plan.md` / `task.md` / `walkthrough.md`, লাইভ স্টেপ চেকলিস্ট |
| **Phase 3** | [03-phase-deep-context-rag-and-symbols.md](./03-phase-deep-context-rag-and-symbols.md) | `src/context/` | পারসিস্টেন্ট হাইব্রিড ভেক্টর+BM25 RAG, LSP সিম্বল গ্রাফ, Rules/Skills লোডার, `/` স্ল্যাশ কমান্ড |
| **Phase 4** | [04-phase-inline-edit-and-terminal-agent.md](./04-phase-inline-edit-and-terminal-agent.md) | `src/features/`, `src/agent/` | ইনলাইন `Ctrl+I` এডিটর ডিফ উইজেট, মাল্টি-ফাইল স্টেজিং বার (**Accept/Reject All**), নিরাপদ টার্মিনাল রানার |
| **Phase 5** | [05-phase-mcp-subagents-and-polish.md](./05-phase-mcp-subagents-and-polish.md) | `src/mcp/`, `src/test/` | MCP ক্লায়েন্ট (`stdio`/`SSE`), ব্যাকগ্রাউন্ড সাব-এজেন্ট, Vitest + `@vscode/test-electron` স্যুট, মার্কেটপ্লেস রিলিজ |
