# Phase 5: MCP সার্ভার ক্লায়েন্ট, সাব-এজেন্ট, টেস্টিং এবং মার্কেটপ্লেস রিলিজ

> **উদ্দেশ্য:** এক্সটার্নাল টুল যুক্ত করার জন্য **Model Context Protocol (MCP)**, ব্যাকগ্রাউন্ড **সাব-এজেন্ট**, পূর্ণাঙ্গ অটোমেটেড টেস্ট স্যুট এবং VS Code Marketplace / Open VSX রিলিজের প্রস্তুতি সম্পন্ন করা।

---

## ৫.১ Model Context Protocol (MCP) ক্লায়েন্ট (`src/mcp/mcpManager.ts`)

GitHub, Postgres, Playwright, Context7-এর মতো যেকোনো এক্সটার্নাল MCP সার্ভারের সাথে সংযোগ:

1. **ডিপেনডেন্সি:** `@modelcontextprotocol/sdk` ইনস্টল করা।
2. **কনফিগারেশন (`.omnicode/mcp.json` বা VS Code সেটিংস):**
   ```json
   {
     "mcpServers": {
       "filesystem": {
         "command": "npx",
         "args": ["-y", "@modelcontextprotocol/server-filesystem", "."]
       }
     }
   }
   ```
3. **ডাইনামিক টুল রেজিস্ট্রেশন:**
   - স্টার্টআপে (এবং `mcp.json` বদলালে) `stdio` বা `SSE` ট্রান্সপোর্ট দিয়ে MCP সার্ভারে কানেক্ট হয়ে `listTools()` কল করা এবং টুলগুলোকে `AgentLoop`-এ যুক্ত করা।
   - চ্যাট হেডারে **MCP Status** ইন্ডিকেটর দেখানো (কতগুলো সার্ভার ও টুল যুক্ত আছে)।

---

## ৫.২ ব্যাকগ্রাউন্ড সাব-এজেন্ট (`src/agent/subagentManager.ts`)

মূল এজেন্টের কনটেক্সট উইন্ডো পরিষ্কার রাখতে বিশেষায়িত কাজ সাব-এজেন্টকে দেওয়া:

- **বিল্ট-ইন সাব-এজেন্ট রোল:**
  - `research`: রিড-অনলি কোডবেস ও ডকুমেন্টেশন এক্সপ্লোরার (ফাস্ট/সাশ্রয়ী মডেল ব্যবহার করে)।
  - `reviewer`: বাগ, এজ-কেস ও সিকিউরিটি ইস্যু যাচাইকারী সিনিয়র কোড রিভিউয়ার।
  - `tester`: ইউনিট টেস্ট লিখে `run_command` দিয়ে চালানো।
- **UI ভিজিবিলিটি:** চ্যাটে প্রতিটি সাব-এজেন্টের লাইভ কার্ড (`Working...` → `Completed`) ও এক্সপ্যান্ডেবল সারাংশ দেখানো।

---

## ৫.৩ টেস্টিং, কোয়ালিটি ও মার্কেটপ্লেস রিলিজ

1. **অটোমেটেড টেস্ট স্যুট:**
   - `AgentLoop`, `RagPipeline`, `ArtifactManager`, `McpManager`, `OllamaProvider`, ও `CloudProvider`-এর ইউনিট টেস্ট (`vitest`)।
   - কমান্ড রেজিস্ট্রেশন, ওয়েভভিউ মেসেজিং, `vscode.diff` ও `CodeActionProvider` যাচাইয়ে `@vscode/test-electron` ইন্টিগ্রেশন টেস্ট।
2. **মার্কেটপ্লেস প্রস্তুতি:**
   - প্রজেক্ট রুটে `LICENSE` (MIT) ও `CHANGELOG.md` যোগ করা।
   - `vsce` ওয়ার্নিং দূর করতে `package.json`-এ `"repository"` ও `"keywords"` যোগ করা।
   - প্রতিটি ট্যাগে `check-types`, `test`, `package` ও `vsce package` চালানোর জন্য GitHub Actions (`.github/workflows/release.yml`) সেটআপ করা।

---

## ৫.৪ চূড়ান্ত রিলিজ চেকলিস্ট

- [ ] শূন্য TypeScript এরর (`npm run check-types`) এবং ১০০% পাস হওয়া ইউনিট ও ইন্টিগ্রেশন টেস্ট।
- [ ] `npx vsce package` কোনো ওয়ার্নিং ছাড়াই সম্পন্ন হওয়া।
- [ ] লোকাল Ollama এবং ক্লাউড API সহ **VS Code** ও **Google Antigravity IDE** উভয় স্থানে যাচাইকৃত।
