# OmniCode AI → সম্পূর্ণ Antigravity ক্লোন: মাস্টার রোডম্যাপ

> **প্রজেক্ট:** OmniCode AI (`omnicode-ai`)
> **ডেভেলপার:** Parag Dhali
> **লক্ষ্য:** OmniCode AI-কে একটি সাধারণ কোডিং অ্যাসিস্ট্যান্ট থেকে VS Code-এর ভেতরেই একটি **সম্পূর্ণ, প্রোডাকশন-গ্রেড Google Antigravity IDE ক্লোনে** রূপান্তর করা — যেখানে থাকবে স্বয়ংক্রিয় মাল্টি-স্টেপ টুল-কলিং এজেন্ট, Planning ও Fast মোড, Artifacts ও লাইভ টাস্ক চেকলিস্ট, হাইব্রিড ভেক্টর RAG + সিম্বল গ্রাফ, ইনলাইন `Ctrl+I` এডিটিং, MCP সার্ভার সাপোর্ট এবং সাব-এজেন্ট অর্কেস্ট্রেশন।

---

## ১. বর্তমান বেসলাইন (ইতিমধ্যেই তৈরি করা হয়েছে)

Phase 1 শুরু করার আগে এই রিপোজিটরিতে নিচের ফিচারগুলো ইতিমধ্যেই তৈরি ও যাচাই করা আছে:

- **মাল্টি-প্রোভাইডার LLM ইঞ্জিন:** `OllamaProvider`, `OpenAICompatibleProvider` (OpenAI / OpenRouter / Groq / LM Studio), `AnthropicProvider`, এবং `GeminiProvider` — লাইভ মডেল ডিসকভারি ও স্ট্রিমিং ক্যানসেলেশন (`AbortSignal`) সহ।
- **নিরাপদ কনফিগারেশন:** VS Code `SecretStorage` API কী ম্যানেজার এবং এন্ডপয়েন্ট এডিটর (`SettingsManager`)।
- **Antigravity স্টাইল সাইডবার UI:** সেশন ড্রয়ার (`☰`), `+ New` চ্যাট, ওয়ার্কস্পেস-ভিত্তিক সেশন সেভ, `+` অ্যাটাচ ও `⚙` API ম্যানেজার বাটন, এবং কম্প্যাক্ট **এজেন্ট অ্যাকশন লগ** (`Read`, `Created`, `Updated`, `Checked`)।
- **কনটেক্সট ও সেফটি:** `Ctrl+L` মাল্টি-সেকশন কোড মার্কিং (`file:start-end`), ফাইল/ফোল্ডার ড্র্যাগ-অ্যান্ড-ড্রপ ও `+` অ্যাটাচ, ফাইল এডিটের আগে `vscode.diff` প্রিভিউ, লোকাল RAG এবং `.md` রুলস/প্ল্যান লোডার।
- **মূল ওয়ার্কফ্লো:** `Ctrl+Shift+I` কোড জেনারেশন, `QuickFix` ডিবাগার অ্যাসিস্ট্যান্ট এবং অটোমেটেড ইউনিট টেস্ট জেনারেটর।

---

## ২. টার্গেট Antigravity ক্লোন আর্কিটেকচার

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

## ৩. ধাপে ধাপে ডেভেলপমেন্ট সূচি

| ধাপ | ফাইল | মূল বিষয়বস্তু |
| :--- | :--- | :--- |
| **Phase 1** | [01-phase-agent-loop-and-tools.md](file:///d:/06_Dev-Projects/omnicode-ai/.plans/bn/01-phase-agent-loop-and-tools.md) | স্বয়ংক্রিয় ReAct টুল-কলিং লুপ, নেটিভ FS/সার্চ/টার্মিনাল টুলস ও অনুমোদন গেট |
| **Phase 2** | [02-phase-planning-fast-modes-and-artifacts.md](file:///d:/06_Dev-Projects/omnicode-ai/.plans/bn/02-phase-planning-fast-modes-and-artifacts.md) | Planning বনাম Fast মোড, লাইভ স্টেপ চেকলিস্ট, ইন্টারঅ্যাক্টিভ Artifacts (`Proceed` বাটন) |
| **Phase 3** | [03-phase-deep-context-rag-and-symbols.md](file:///d:/06_Dev-Projects/omnicode-ai/.plans/bn/03-phase-deep-context-rag-and-symbols.md) | পারসিস্টেন্ট হাইব্রিড এমবেডিং+BM25 RAG, LSP সিম্বল গ্রাফ, Skills ও Slash Commands |
| **Phase 4** | [04-phase-inline-edit-and-terminal-agent.md](file:///d:/06_Dev-Projects/omnicode-ai/.plans/bn/04-phase-inline-edit-and-terminal-agent.md) | ইনলাইন `Ctrl+I` এডিটর উইজেট, মাল্টি-ফাইল ডিফ স্টেজিং ও নিরাপদ টার্মিনাল রানার |
| **Phase 5** | [05-phase-mcp-subagents-and-polish.md](file:///d:/06_Dev-Projects/omnicode-ai/.plans/bn/05-phase-mcp-subagents-and-polish.md) | MCP সার্ভার ইন্টিগ্রেশন, ব্যাকগ্রাউন্ড সাব-এজেন্ট, E2E টেস্ট ও মার্কেটপ্লেস রিলিজ |
