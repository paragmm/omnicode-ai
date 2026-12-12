# Phase 1: স্বয়ংক্রিয় এজেন্ট লুপ এবং নেটিভ টুল কলিং

> **উদ্দেশ্য:** OmniCode AI-কে সাধারণ প্রশ্নোত্তর চ্যাটবট থেকে একটি **মাল্টি-স্টেপ স্বয়ংক্রিয় এজেন্টে** রূপান্তর করা, যা কাজ শেষ না হওয়া পর্যন্ত নিজে থেকেই ফাইল পড়তে, কোড সার্চ করতে, ফাইল এডিট করতে, টার্মিনাল কমান্ড চালাতে এবং ডায়াগনস্টিকস চেক করতে পারবে।

---

## ১.১ ইউনিফাইড টুল-কলিং প্রোভাইডার ইন্টারফেস

সব প্রোভাইডারে স্ট্রাকচার্ড টুল কলিং সাপোর্ট করতে `src/providers/baseProvider.ts` আপডেট করতে হবে:

```typescript
export interface ToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, unknown>; // JSON Schema
}

export interface ToolCall {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
}

export interface ToolResult {
  toolCallId: string;
  name: string;
  output: string;
  isError?: boolean;
}
```

### প্রোভাইডার অ্যাডাপ্টার আপডেট
- **`OllamaProvider` (`src/providers/ollamaProvider.ts`):** `POST /api/chat`-এ `tools` পাঠানো এবং NDJSON স্ট্রিম থেকে `message.tool_calls` পার্স করা। যেসব লোকাল মডেলে নেটিভ টুল-কলিং নেই, তাদের জন্য XML/JSON ফলব্যাক পার্সার রাখা।
- **`OpenAICompatibleProvider` (`src/providers/cloudProvider.ts`):** `tools` ও `tool_choice: "auto"` পাঠানো এবং স্ট্রিম থেকে `delta.tool_calls` একত্রিত করা।
- **`AnthropicProvider` (`src/providers/cloudProvider.ts`):** `tools` ম্যাপ করা এবং `tool_use` ব্লক ও `tool_result` মেসেজ হ্যান্ডেল করা।
- **`GeminiProvider` (`src/providers/cloudProvider.ts`):** `functionDeclarations` ম্যাপ করা এবং `functionCall` / `functionResponse` পার্ট হ্যান্ডেল করা।

---

## ১.২ নেটিভ এজেন্ট টুলসেট (`src/agent/tools/`)

`src/agent/tools/` ফোল্ডারে নিরাপদ ও মডুলার টুল তৈরি করা:

1. **`readFileTool.ts` (`read_file`)**
   - প্যারামিটার: `path`, `startLine?`, `endLine?`
   - লাইন নম্বরসহ ফাইল পড়ে; ওয়ার্কস্পেসের বাইরের পাথ ব্লক করে। অ্যাকশন লগে `Read` দেখায়।
2. **`writeFileTool.ts` (`write_file`) এবং `editFileTool.ts` (`edit_file`)**
   - `edit_file` (`path`, `target`, `replacement`) দিয়ে নির্দিষ্ট অংশ বদলানো এবং প্রয়োজনে `vscode.diff` প্রিভিউ দেখানো।
   - প্রতিটি এডিটের পর অটোমেটিক `getDocumentDiagnostics` চালিয়ে নতুন কোনো এরর থাকলে এজেন্টকে জানানো যাতে সে নিজেই ঠিক করতে পারে।
   - অ্যাকশন লগে `Created` / `Updated` / `Checked` দেখায়।
3. **`searchWorkspaceTool.ts` (`search_files`, `list_dir`)**
   - `list_dir`: `.gitignore` মেনে ফাইল ও ফোল্ডারের তালিকা দেখানো।
   - `search_files`: পুরো ওয়ার্কস্পেসে টেক্সট/রেজেক্স সার্চ করে `file:line: match` রিটার্ন করা।
4. **`runCommandTool.ts` (`run_command`)**
   - ওয়ার্কস্পেস রুটে `child_process.spawn` ব্যবহার করে শেল কমান্ড চালানো।
   - **সিকিউরিটি গেট:** কমান্ড চালানোর আগে চ্যাটে **Approve / Deny** কার্ড দেখিয়ে ইউজারের অনুমতি নেওয়া।
   - এক্সিট কোড ও stdout/stderr (সর্বোচ্চ ৮,০০০ অক্ষর) চ্যাটের টার্মিনাল কার্ডে স্ট্রিম করা।
5. **`webSearchTool.ts` (`web_search`, `fetch_url`)**
   - `web_search`: ইন্টারনেট থেকে সার্চ করে (জিরো-কনফিগ DuckDuckGo অথবা `SecretStorage`-এ রাখা অপশনাল Tavily/Brave/Serper API কী দিয়ে) সাম্প্রতিক ডকুমেন্টেশন, লাইব্রেরি API ও এররের সমাধান (`title`, `url`, `snippet`) খুঁজে আনে।
   - `fetch_url`: যেকোনো ডকুমেন্টেশন বা ওয়েবপেজ URL থেকে HTML পরিষ্কার টেক্সট/Markdown-এ রূপান্তর করে (সর্বোচ্চ ৮,০০০ অক্ষর) এজেন্টের কনটেক্সটে যোগ করে যাতে সে সেই অনুযায়ী কোড লিখতে পারে।
   - অ্যাকশন লগে `Searched Web` / `Read URL` দেখায় (এবং সেটিংসে ইন্টারনেট অ্যাক্সেস অন/অফ করার টগল থাকবে)।

---

## ১.৩ এজেন্ট অর্কেস্ট্রেটর লুপ (`src/agent/agentLoop.ts`)

1. সিস্টেম প্রম্পট, অ্যাক্টিভ টুলস এবং ওয়ার্কস্পেস কনটেক্সট প্রস্তুত করা।
2. `tools` সহ `provider.streamChat(...)` কল করা।
3. মডেল `toolCalls` দিলে টুলগুলো চালিয়ে `tool_result` মেসেজ হিসেবে কনটেক্সটে যোগ করা এবং পুনরায় লুপ চালানো (সর্বোচ্চ `MAX_ITERATIONS = 15`, **■ Stop** দিয়ে যেকোনো সময় থামানো যাবে)।
4. চূড়ান্ত উত্তর এলে সেশন হিস্টোরিতে সেভ করা।

---

## ১.৪ লাইভ এক্সিকিউশন টাইমলাইন ও সম্পূর্ণ স্বচ্ছতা (User Visibility)

এজেন্ট কখন কী করছে তা যেন ব্যবহারকারী **সাথে সাথেই স্পষ্ট দেখতে পান**:

- **রিয়েল-টাইম স্ট্যাটাস ব্যানার:** বর্তমান কাজের লাইভ অবস্থা দেখানো (`Thinking...`, `কোডবেস সার্চ হচ্ছে...`, `ইন্টারনেট সার্চ হচ্ছে...`, `ফাইল এডিট হচ্ছে...`, `কমান্ড চলছে...`, `অনুমোদনের অপেক্ষায়...`)।
- **লাইভ টুল-কল টাইমলাইন কার্ড:** প্রতিটি টুল শুরু হওয়ার সাথে সাথেই কার্ড দেখাবে (`⏳ Running...`) এবং শেষ হলে সময় ও ফলাফলসহ আপডেট হবে (`✓ Done in 0.4s` বা `✕ Failed`), সাথে ক্লিক করে ইনপুট/আউটপুট দেখার সুবিধা:
  - `Read` / `Search` / `Web Search` / `Read URL`
  - `Created` / `Updated` (`+যোগ / -বাদ` লাইন সংখ্যাসহ) / `Checked` (ডায়াগনস্টিকস)
  - `Terminal` (লাইভ stdout/stderr স্ট্রিমিং ও এক্সিট কোড)
- **স্পষ্ট অনুমোদন কার্ড:** কমান্ড চালানো বা ফাইল পরিবর্তনের আগে স্পষ্ট **Approve / Deny** বা **Accept / Discard** কার্ড দেখানো।

---

## ১.৫ যাচাইকরণ চেকলিস্ট

- [ ] `read_file`, `edit_file` এবং পাথ-ট্রাভার্সাল গার্ডের ইউনিট টেস্ট (`src/test/agentTools.test.ts`)।
- [ ] মক টুল-কলিং প্রোভাইডার দিয়ে `AgentLoop`-এর ইউনিট টেস্ট।
- [ ] ম্যানুয়াল টেস্ট: এজেন্টকে বলুন *"OllamaOfflineError কোথায় হ্যান্ডেল করা হয়েছে খুঁজে বের করে তার জন্য ইউনিট টেস্ট লেখো"* — সার্চ, রিড, ফাইল তৈরি এবং `npm test` চালানো যাচাই করা।
