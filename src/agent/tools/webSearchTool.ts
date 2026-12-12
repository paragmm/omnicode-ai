import { AgentTool, ToolContext } from '../toolRegistry';

const MAX_WEB_CHARS = 8_000;

export class WebSearchTool implements AgentTool {
  readonly definition = {
    name: 'web_search',
    description:
      'Search the internet for documentation, programming solutions, and technical references.',
    parameters: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Search query.',
        },
      },
      required: ['query'],
    },
  };

  constructor(private readonly fetchImpl: typeof fetch = fetch) {}

  async execute(
    args: Record<string, unknown>,
    ctx: ToolContext
  ): Promise<string> {
    const query = String(args.query ?? '').trim();
    if (!query) {
      throw new Error('query is required.');
    }

    ctx.eventBus.emitFocus({
      text: `Searching web: ${query}`,
      active: true,
    });

    const results: string[] = [];

    // 1. Google News RSS (great for latest news & current events)
    try {
      const newsUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(
        query
      )}&hl=en-IN&gl=IN&ceid=IN:en`;
      const newsRes = await this.fetchImpl(newsUrl, { signal: ctx.signal });
      if (newsRes.ok) {
        const xml = await newsRes.text();
        const itemRegex =
          /<item>[\s\S]*?<title>([\s\S]*?)<\/title>[\s\S]*?<link>([\s\S]*?)<\/link>(?:[\s\S]*?<pubDate>([\s\S]*?)<\/pubDate>)?/gi;
        let match: RegExpExecArray | null;
        let count = 0;
        while ((match = itemRegex.exec(xml)) !== null && count < 4) {
          const title = decodeHtml(match[1].replace(/<!\[CDATA\[|\]\]>/g, '').trim());
          const link = match[2].trim();
          const pubDate = match[3] ? ` (${match[3].trim()})` : '';
          if (title && link) {
            results.push(`[News] ${title}${pubDate}\n   URL: ${link}`);
            count += 1;
          }
        }
      }
    } catch {
      // Continue to other sources
    }

    // 2. StackOverflow Search API (zero-config, structured coding results)
    try {
      const soUrl = `https://api.stackexchange.com/2.3/search/advanced?order=desc&sort=relevance&q=${encodeURIComponent(
        query
      )}&site=stackoverflow`;
      const soRes = await this.fetchImpl(soUrl, { signal: ctx.signal });
      if (soRes.ok) {
        const soData = (await soRes.json()) as {
          items?: Array<{
            title?: string;
            link?: string;
            is_answered?: boolean;
            score?: number;
          }>;
        };
        for (const item of (soData.items ?? []).slice(0, 4)) {
          if (item.title && item.link) {
            results.push(
              `[StackOverflow] ${decodeHtml(item.title)} (score: ${
                item.score ?? 0
              }${item.is_answered ? ', answered' : ''})\n   URL: ${item.link}`
            );
          }
        }
      }
    } catch {
      // Continue to fallback sources
    }

    // 2. DuckDuckGo Instant Answer JSON API
    try {
      const ddgUrl = `https://api.duckduckgo.com/?q=${encodeURIComponent(
        query
      )}&format=json&no_html=1&skip_disambig=1`;
      const ddgRes = await this.fetchImpl(ddgUrl, { signal: ctx.signal });
      if (ddgRes.ok) {
        const ddgData = (await ddgRes.json()) as {
          AbstractText?: string;
          AbstractURL?: string;
          RelatedTopics?: Array<{ Text?: string; FirstURL?: string }>;
        };
        if (ddgData.AbstractText) {
          results.push(
            `[Summary] ${ddgData.AbstractText}\n   URL: ${
              ddgData.AbstractURL ?? ''
            }`
          );
        }
        for (const topic of (ddgData.RelatedTopics ?? []).slice(0, 2)) {
          if (topic.Text && topic.FirstURL) {
            results.push(`[Topic] ${topic.Text}\n   URL: ${topic.FirstURL}`);
          }
        }
      }
    } catch {
      // Continue to Wikipedia fallback
    }

    // 3. Wikipedia Search API fallback when results are sparse
    if (results.length < 2) {
      try {
        const wikiUrl = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
          query
        )}&format=json&srlimit=3`;
        const wikiRes = await this.fetchImpl(wikiUrl, { signal: ctx.signal });
        if (wikiRes.ok) {
          const wikiData = (await wikiRes.json()) as {
            query?: {
              search?: Array<{ title?: string; snippet?: string }>;
            };
          };
          for (const item of wikiData.query?.search ?? []) {
            if (item.title) {
              results.push(
                `[Wikipedia] ${item.title}\n   URL: https://en.wikipedia.org/wiki/${encodeURIComponent(
                  item.title.replace(/ /g, '_')
                )}\n   ${stripTags(item.snippet ?? '')}`
              );
            }
          }
        }
      } catch {
        // Ignore network errors
      }
    }

    ctx.eventBus.emitActionLog({
      verb: 'Web Search',
      file: query,
      detail: `${results.length} result(s)`,
    });

    return results.length > 0
      ? results.join('\n\n')
      : 'No web search results found.';
  }
}

export class FetchUrlTool implements AgentTool {
  readonly definition = {
    name: 'fetch_url',
    description:
      'Fetch a webpage or documentation URL and extract readable text content.',
    parameters: {
      type: 'object',
      properties: {
        url: {
          type: 'string',
          description: 'HTTP/HTTPS URL to read.',
        },
      },
      required: ['url'],
    },
  };

  constructor(private readonly fetchImpl: typeof fetch = fetch) {}

  async execute(
    args: Record<string, unknown>,
    ctx: ToolContext
  ): Promise<string> {
    const targetUrl = String(args.url ?? '').trim();
    if (!/^https?:\/\//i.test(targetUrl)) {
      throw new Error('Only http:// and https:// URLs are supported.');
    }

    ctx.eventBus.emitFocus({
      text: `Reading URL: ${targetUrl}`,
      active: true,
    });

    const res = await this.fetchImpl(targetUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 OmniCodeAI/0.0.1',
      },
      signal: ctx.signal,
    });

    if (!res.ok) {
      throw new Error(`Failed to fetch URL (status ${res.status})`);
    }

    const raw = await res.text();
    const cleaned = stripTags(
      raw
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    )
      .replace(/\s{2,}/g, ' ')
      .trim();

    ctx.eventBus.emitActionLog({
      verb: 'Read URL',
      file: targetUrl,
      detail: `${Math.min(cleaned.length, MAX_WEB_CHARS)} chars`,
    });

    return cleaned.length > MAX_WEB_CHARS
      ? `${cleaned.slice(0, MAX_WEB_CHARS)}\n... [truncated]`
      : cleaned;
  }
}

function stripTags(html: string): string {
  return decodeHtml(html.replace(/<[^>]+>/g, ' ')).trim();
}

function decodeHtml(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ');
}
