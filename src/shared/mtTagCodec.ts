function escapeHtmlText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function unescapeHtmlText(text: string): string {
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#x27;|&#39;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/&gt;/gi, '>')
    .replace(/&lt;/gi, '<')
    .replace(/&amp;/gi, '&');
}

/**
 * Encodes `<tN>...</tN>` and `<xN/>` inline markers into HTML spans
 * suitable for Microsoft Translator (`textType=html`) and Google Cloud v2 (`format=html`).
 */
export function encodeInlineTagsToHtml(text: string): string {
  const tokenRe = /(<t(\d+)>|<\/t(\d+)>|<x(\d+)\s*\/>)/g;
  let out = '';
  let lastIdx = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > lastIdx) {
      out += escapeHtmlText(text.slice(lastIdx, match.index));
    }
    lastIdx = tokenRe.lastIndex;

    if (match[2] !== undefined) {
      out += `<span data-t="${match[2]}">`;
    } else if (match[3] !== undefined) {
      out += '</span>';
    } else if (match[4] !== undefined) {
      out += `<span translate="no" class="notranslate">__WTX${match[4]}__</span>`;
    }
  }

  if (lastIdx < text.length) {
    out += escapeHtmlText(text.slice(lastIdx));
  }
  return out;
}

/**
 * Decodes HTML returned by Microsoft Translator or Google Cloud v2 back into
 * `<tN>...</tN>` and `<xN/>` inline markers.
 */
export function decodeHtmlToInlineTags(html: string): string {
  // Restore opaque placeholders first
  const withOpaque = html
    .replace(/<span\b[^>]*>\s*__WTX(\d+)__\s*<\/span>/gi, '__WTX_TOKEN_$1__')
    .replace(/__WTX(\d+)__/g, '__WTX_TOKEN_$1__');

  const tagRe = /(<span\b([^>]*)>|<\/span>|<[^>]+>)/gi;
  const stack: Array<{ isTracked: boolean; id?: string }> = [];
  let out = '';
  let lastIdx = 0;
  let match: RegExpExecArray | null;

  const restoreTextChunk = (rawChunk: string): string =>
    unescapeHtmlText(rawChunk).replace(/__WTX_TOKEN_(\d+)__/g, '<x$1/>');

  while ((match = tagRe.exec(withOpaque)) !== null) {
    if (match.index > lastIdx) {
      out += restoreTextChunk(withOpaque.slice(lastIdx, match.index));
    }
    lastIdx = tagRe.lastIndex;

    const fullTag = match[1];
    if (fullTag.toLowerCase().startsWith('<span')) {
      const attrs = match[2] || '';
      const idMatch = attrs.match(/\bdata-t\s*=\s*["']?(\d+)["']?/i);
      if (idMatch) {
        stack.push({ isTracked: true, id: idMatch[1] });
        out += `<t${idMatch[1]}>`;
      } else {
        stack.push({ isTracked: false });
      }
    } else if (fullTag.toLowerCase() === '</span>') {
      const top = stack.pop();
      if (top?.isTracked && top.id !== undefined) {
        out += `</t${top.id}>`;
      }
    }
    // Any stray non-span HTML tags are dropped safely
  }

  if (lastIdx < withOpaque.length) {
    out += restoreTextChunk(withOpaque.slice(lastIdx));
  }

  return out.trim();
}

/**
 * Encodes `<tN>...</tN>` and `<xN/>` into bracketed plain-text markers
 * for free Google endpoints that operate on plain text.
 */
export function encodeInlineTagsForPlainMt(text: string): string {
  return text
    .replace(/<t(\d+)>/g, '[[T$1]]')
    .replace(/<\/t(\d+)>/g, '[[/T$1]]')
    .replace(/<x(\d+)\s*\/>/g, '[[X$1]]');
}

/**
 * Decodes bracketed plain-text markers back to `<tN>...</tN>` and `<xN/>`,
 * tolerating spaces or full-width brackets introduced by MT engines.
 */
export function decodePlainMtToInlineTags(text: string): string {
  return text
    .replace(/[【\[]\s*[【\[]\s*(\/?)\s*([TX])\s*(\d+)\s*[】\]]\s*[】\]]/gi, (_m, slash: string, kind: string, id: string) => {
      const upper = kind.toUpperCase();
      if (upper === 'X') {
        return `<x${id}/>`;
      }
      return slash ? `</t${id}>` : `<t${id}>`;
    })
    .trim();
}
