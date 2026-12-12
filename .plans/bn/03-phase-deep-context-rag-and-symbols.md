# Phase 3: সিম্যান্টিক ভেক্টর RAG, LSP সিম্বল গ্রাফ এবং Skills/Slash Commands

> **উদ্দেশ্য:** কোডবেস বোঝার ক্ষমতাকে সাধারণ কীওয়ার্ড ম্যাচিং থেকে **হাইব্রিড ভেক্টর + BM25 RAG**, **VS Code Language Server সিম্বল রেজোলিউশন**, এবং **Antigravity Skills, Rules ও Slash Commands**-এ উন্নীত করা।

---

## ৩.১ পারসিস্টেন্ট হাইব্রিড ভেক্টর + BM25 RAG (`src/context/ragPipeline.ts`)

1. **এমবেডিং সাপোর্ট (`src/context/embedder.ts`):**
   - **লোকাল Ollama এমবেডিং:** `POST ${ollamaBaseUrl}/api/embeddings` ব্যবহার করে ইনস্টল করা এমবেডিং মডেল (`nomic-embed-text`, `qwen3-embedding`, `mxbai-embed-large`) অটো-ডিটেক্ট করা।
   - **ক্লাউড এমবেডিং:** API কী থাকলে অপশনাল OpenAI `text-embedding-3-small` বা Gemini `text-embedding-004`।
   - **জিরো-কনফিগ ফলব্যাক:** কোনো এমবেডিং মডেল না থাকলে স্বয়ংক্রিয়ভাবে BM25 + আইডেন্টিফায়ার-ওয়েটেড স্কোরিং ব্যবহার করা।
2. **ডিস্ক পারসিস্টেন্স (`.omnicode/rag-index.json`):**
   - ফাইলের SHA-256 হ্যাশ ও চাঙ্ক ভেক্টর সেভ রাখা যাতে রিস্টার্টের পর অপরিবর্তিত ফাইল আবার এমবেড করতে না হয়।
   - **`OmniCode AI: View RAG Index`** কমান্ড যোগ করা যাতে ইউজার ইনডেক্স করা ফাইল, চাঙ্ক সংখ্যা ও এমবেডিং স্ট্যাটাস দেখতে পারেন।
3. **হাইব্রিড স্কোরিং:**
   - Cosine similarity (`0.7`) + BM25 কীওয়ার্ড স্কোর (`0.3`) একত্রিত করে Reciprocal Rank Fusion (RRF) দিয়ে র‍্যাঙ্কিং।

---

## ৩.২ LSP সিম্বল গ্রাফ (`src/context/symbolResolver.ts`)

VS Code-এর বিল্ট-ইন Language Server Protocol কমান্ড ব্যবহার করে এজেন্টকে কোডের স্ট্রাকচার বুঝতে সাহায্য করা:

- `vscode.executeDocumentSymbolProvider` → ফাইলের ফাংশন, ক্লাস, ইন্টারফেস ও মেথডের তালিকা।
- `vscode.executeDefinitionProvider` → কার্সার বা `Ctrl+L` সিলেকশনের সিম্বলের মূল ডেফিনিশনে যাওয়া।
- `vscode.executeReferenceProvider` → কোনো ফাংশন পরিবর্তন করার আগে সব কল-সাইট খুঁজে বের করা।
- এজেন্ট টুল হিসেবে যুক্ত করা: `get_file_symbols`, `find_definition`, `find_references`।

---

## ৩.৩ Rules, Skills এবং Slash Commands

1. **ওয়ার্কস্পেস Rules ও Skills লোডার (`src/context/skillsManager.ts`):**
   - `.omnicode/rules/*.md` (সবসময় চালু থাকা প্রজেক্ট রুলস) লোড করা।
   - `.omnicode/skills/<name>/SKILL.md` (প্রয়োজন অনুযায়ী বা `@skill:name` লিখলে লোড হওয়া ডোমেইন নির্দেশনা) ডিসকভার করা।
2. **চ্যাট ইনপুটে Slash Commands (`/` অটোকমপ্লিট মেনু `chat.js`-এ):**
   - `/plan` — Planning মোডে গিয়ে `implementation_plan.md` তৈরি করা।
   - `/fix` — ওয়ার্কস্পেসের সব ডায়াগনস্টিক এরর সংগ্রহ করে সমাধান প্রস্তাব করা।
   - `/test` — অ্যাক্টিভ ফাইল/সিলেকশনের জন্য ইউনিট টেস্ট তৈরি করা।
   - `/compact` — পুরনো চ্যাট হিস্টোরি সংক্ষেপ করে কনটেক্সট উইন্ডো খালি করা।
   - `/clear` — নতুন সেশন শুরু করা।

---

## ৩.৪ যাচাইকরণ চেকলিস্ট

- [ ] Cosine similarity, RRF হাইব্রিড র‍্যাঙ্কিং ও SHA-256 ক্যাশের ইউনিট টেস্ট।
- [ ] চ্যাট বক্সে `/` টাইপ করলে স্ল্যাশ-কমান্ড অটোকমপ্লিট পপআপ দেখা যাওয়া।
- [ ] `OmniCode AI: View RAG Index` কমান্ডে ইনডেক্স স্ট্যাটাস দেখা যাওয়া।
