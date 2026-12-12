import { AgentTool, ToolContext } from '../toolRegistry';

const MAX_WEB_CHARS = 8_000;

export class WebSearchTool implements AgentTool {
  readonly definition = {
    name: 'web_search',
    description:
      'Search the internet for documentation, API references, or error solutions.',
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

    const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 OmniCodeAI/0.0.1',
      },
      signal: ctx.signal,
    });

    if (!res.ok) {
      throw new Error(`Web search failed with status ${res.status}`);
    }

    const html = await res.text();
    const results: string[] = [];
    const linkRegex =
      /<a[^>]*class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
    const snippetRegex =
      /<a[^>]*class="result__snippet"[^>]*>([\s\S]*?)<\/a>/gi;

    const links: Array<{ url: string; title: string }> = [];
    let match: RegExpExecArray | null;
    while ((match = linkRegex.exec(html)) !== null && links.length < 6) {
      links.push({
        url: decodeHtml(match[1]),
        title: stripTags(match[2]),
      });
    }

    const snippets: string[] = [];
    while ((match = snippetRegex.exec(html)) !== null && snippets.length < 6) {
      snippets.push(stripTags(match[1]));
    }

    for (let i = 0; i < links.length; i++) {
      results.push(
        `${i + 1}. ${links[i].title}\n   URL: ${links[i].url}\n   ${snippets[i] ?? ''}`
      );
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

    const res = await fetch(targetUrl, {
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
