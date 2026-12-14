/**
 * Telegram HTML <-> Visual Editor Converters
 * 
 * Telegram supports a strict subset of HTML:
 * <b>bold</b>, <strong>bold</strong>
 * <i>italic</i>, <em>italic</em>
 * <u>underline</u>, <ins>underline</ins>
 * <s>strikethrough</s>, <strike>strikethrough</strike>, <del>strikethrough</del>
 * <span class="tg-spoiler">spoiler</span>
 * <b>content</b>
 * <a href="http://www.example.com/">inline URL</a>
 * <code>inline fixed-width code</code>
 * <pre>pre-formatted fixed-width code block</pre>
 */

/**
 * Converts Telegram HTML or Markdown text into rich visual HTML for contentEditable.
 */
export function telegramHtmlToVisualHtml(rawText: string): string {
  if (!rawText) return '';

  let html = rawText;

  // Convert basic markdown if present to tags
  // **bold** or __bold__
  html = html.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
  html = html.replace(/__(.+?)__/g, '<b>$1</b>');
  // *italic* or _italic_ (not inside words)
  html = html.replace(/(^|[\s(])\*([^\s*]+[^*]*?)\*(?=[\s).,!?:;]|$)/g, '$1<i>$2</i>');
  html = html.replace(/(^|[\s(])_([^\s_]+[^_]*?)_(?=[\s).,!?:;]|$)/g, '$1<i>$2</i>');
  // `code`
  html = html.replace(/`([^`]+)`/g, '<code>$1</code>');

  // Convert Telegram tags to styled visual HTML tags
  // <b> -> <strong class="font-bold">
  html = html.replace(/<\/?b>/gi, (match) => (match.startsWith('</') ? '</strong>' : '<strong class="font-bold">'));
  html = html.replace(/<\/?strong>/gi, (match) => (match.startsWith('</') ? '</strong>' : '<strong class="font-bold">'));

  // <i> -> <em class="italic">
  html = html.replace(/<\/?i>/gi, (match) => (match.startsWith('</') ? '</em>' : '<em class="italic">'));
  html = html.replace(/<\/?em>/gi, (match) => (match.startsWith('</') ? '</em>' : '<em class="italic">'));

  // <u> -> <u class="underline">
  html = html.replace(/<\/?u>/gi, (match) => (match.startsWith('</') ? '</u>' : '<u class="underline">'));
  html = html.replace(/<\/?ins>/gi, (match) => (match.startsWith('</') ? '</u>' : '<u class="underline">'));

  // <s> -> <s class="line-through">
  html = html.replace(/<\/?s>/gi, (match) => (match.startsWith('</') ? '</s>' : '<s class="line-through">'));
  html = html.replace(/<\/?strike>/gi, (match) => (match.startsWith('</') ? '</s>' : '<s class="line-through">'));
  html = html.replace(/<\/?del>/gi, (match) => (match.startsWith('</') ? '</s>' : '<s class="line-through">'));

  // <code> -> <code class="px-1.5 py-0.5 rounded font-mono text-emerald-600 dark:text-emerald-400 bg-slate-100 dark:bg-slate-800 text-xs">
  html = html.replace(/<code>/gi, '<code class="px-1.5 py-0.5 rounded font-mono text-emerald-600 dark:text-emerald-400 bg-slate-100 dark:bg-slate-800 text-xs">');

  // Links styling
  html = html.replace(/<a\s+href="([^"]+)">/gi, '<a href="$1" target="_blank" rel="noopener noreferrer" class="text-blue-600 dark:text-blue-400 underline hover:text-blue-800 transition">');

  // Convert newlines into paragraphs or brs if raw text with newlines
  if (!html.includes('<p>') && !html.includes('<div>')) {
    const paragraphs = html.split(/\n\n+/);
    if (paragraphs.length > 1) {
      html = paragraphs
        .map((p) => `<p>${p.replace(/\n/g, '<br>')}</p>`)
        .join('');
    } else {
      html = html.replace(/\n/g, '<br>');
    }
  }

  return html;
}

/**
 * Converts DOM / visual HTML back into clean Telegram HTML (tags <b>, <i>, <u>, <s>, <code>, <a>).
 */
export function visualHtmlToTelegramHtml(rootElementOrHtml: HTMLElement | string): string {
  if (typeof rootElementOrHtml === 'string') {
    if (!rootElementOrHtml.trim()) return '';
    const container = document.createElement('div');
    container.innerHTML = rootElementOrHtml;
    return visualHtmlToTelegramHtml(container);
  }

  const root = rootElementOrHtml;

  function traverse(node: Node): string {
    if (node.nodeType === Node.TEXT_NODE) {
      return node.textContent || '';
    }

    if (node.nodeType !== Node.ELEMENT_NODE) {
      return '';
    }

    const el = node as HTMLElement;
    const tagName = el.tagName.toLowerCase();

    // Line breaks
    if (tagName === 'br') {
      return '\n';
    }

    let childrenText = '';
    for (let i = 0; i < el.childNodes.length; i++) {
      childrenText += traverse(el.childNodes[i]);
    }

    switch (tagName) {
      case 'b':
      case 'strong':
        return childrenText.trim() ? `<b>${childrenText}</b>` : '';

      case 'i':
      case 'em':
        return childrenText.trim() ? `<i>${childrenText}</i>` : '';

      case 'u':
      case 'ins':
        return childrenText.trim() ? `<u>${childrenText}</u>` : '';

      case 's':
      case 'strike':
      case 'del':
        return childrenText.trim() ? `<s>${childrenText}</s>` : '';

      case 'code':
        return childrenText.trim() ? `<code>${childrenText}</code>` : '';

      case 'pre':
        return childrenText.trim() ? `<pre>${childrenText}</pre>` : '';

      case 'a': {
        const href = el.getAttribute('href');
        if (href && childrenText.trim()) {
          return `<a href="${href}">${childrenText}</a>`;
        }
        return childrenText;
      }

      case 'p':
      case 'div':
      case 'h1':
      case 'h2':
      case 'h3':
      case 'h4':
      case 'h5':
      case 'h6':
      case 'li': {
        // Block-level element
        const trimmed = childrenText.trim();
        if (!trimmed) return '\n\n';
        // For headings, wrap in <b> if not already bold
        if (tagName.startsWith('h') && !trimmed.startsWith('<b>')) {
          return `\n\n<b>${trimmed}</b>\n\n`;
        }
        return `\n\n${childrenText}\n\n`;
      }

      default:
        // Pass-through children
        return childrenText;
    }
  }

  let result = '';
  for (let i = 0; i < root.childNodes.length; i++) {
    result += traverse(root.childNodes[i]);
  }

  // Clean excessive newlines: normalize to max 2 consecutive newlines
  result = result
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return result;
}

/**
 * Strips HTML tags completely to get pure text content (useful for character counting and raw preview).
 */
export function stripHtmlTags(html: string): string {
  if (!html) return '';
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<\/div>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();
}
