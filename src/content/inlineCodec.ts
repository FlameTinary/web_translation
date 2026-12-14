export interface SerializedInline {
  text: string;
  plainText: string;
  tagTemplates: Map<number, Element>;
  opaqueNodes: Map<number, Node>;
}

const PRESERVED_INLINE_TAGS = new Set([
  'A',
  'STRONG',
  'B',
  'EM',
  'I',
  'U',
  'S',
  'DEL',
  'INS',
  'MARK',
  'SMALL',
  'SUB',
  'SUP',
  'SPAN',
  'ABBR',
  'CITE',
  'Q',
  'TIME',
]);

const OPAQUE_INLINE_TAGS = new Set([
  'CODE',
  'KBD',
  'SAMP',
  'VAR',
  'SVG',
  'IMG',
  'BR',
  'WBR',
  'INPUT',
  'BUTTON',
  'SELECT',
  'TEXTAREA',
  'VIDEO',
  'AUDIO',
  'CANVAS',
  'MATH',
  'PICTURE',
]);

export const SKIP_COMPLETELY_TAGS = new Set([
  'SCRIPT',
  'STYLE',
  'TEMPLATE',
  'NOSCRIPT',
  'HEAD',
  'META',
  'LINK',
  'TITLE',
  'IFRAME',
  'OBJECT',
  'EMBED',
  'PARAM',
  'SOURCE',
  'TRACK',
  'BASE',
  'COL',
  'COLGROUP',
]);

export function shouldSkipInlineElement(el: Element): boolean {
  if (SKIP_COMPLETELY_TAGS.has(el.tagName.toUpperCase())) return true;
  if (el.id === 'wt-floating-root') return true;
  if (el.hasAttribute('data-wt-ignore') || el.classList.contains('wt-trans')) return true;
  if (el.hasAttribute('hidden') || el.getAttribute('aria-hidden') === 'true') return true;
  if (el.getAttribute('translate') === 'no' || el.classList.contains('notranslate')) return true;
  if (el.getAttribute('contenteditable') === 'true') return true;

  try {
    const win = el.ownerDocument?.defaultView;
    if (win) {
      const style = win.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') {
        return true;
      }
    }
  } catch {
    // Safe fallback in non-layout environments
  }

  return false;
}

function normalizeTextChunk(raw: string): string {
  return raw.replace(/[\t\r\n]+/g, ' ').replace(/ {2,}/g, ' ');
}

export function serializeInlineNodes(nodes: Node[]): SerializedInline {
  const tagTemplates = new Map<number, Element>();
  const opaqueNodes = new Map<number, Node>();
  let nextTagId = 0;
  let nextOpaqueId = 0;

  function walk(node: Node): { tagged: string; plain: string } {
    if (node.nodeType === Node.TEXT_NODE) {
      const normalized = normalizeTextChunk(node.textContent ?? '');
      return { tagged: normalized, plain: normalized };
    }

    if (node.nodeType !== Node.ELEMENT_NODE) {
      return { tagged: '', plain: '' };
    }

    const el = node as Element;
    if (shouldSkipInlineElement(el)) {
      return { tagged: '', plain: '' };
    }

    const tag = el.tagName.toUpperCase();

    if (OPAQUE_INLINE_TAGS.has(tag)) {
      const id = nextOpaqueId++;
      opaqueNodes.set(id, el);
      const placeholderPlain = tag === 'BR' ? '\n' : ' ';
      return { tagged: `<x${id}/>`, plain: placeholderPlain };
    }

    if (PRESERVED_INLINE_TAGS.has(tag)) {
      const id = nextTagId++;
      // Check if it has any translatable text content
      let innerTagged = '';
      let innerPlain = '';
      for (const child of Array.from(el.childNodes)) {
        const res = walk(child);
        innerTagged += res.tagged;
        innerPlain += res.plain;
      }

      if (!innerPlain.trim()) {
        // Icon-only span/i/etc.: revert tag ID and treat as opaque node
        nextTagId = id;
        const opaqueId = nextOpaqueId++;
        opaqueNodes.set(opaqueId, el);
        return { tagged: `<x${opaqueId}/>`, plain: '' };
      }

      tagTemplates.set(id, el);
      return {
        tagged: `<t${id}>${innerTagged}</t${id}>`,
        plain: innerPlain,
      };
    }

    // Other inline elements: unwrap children
    let tagged = '';
    let plain = '';
    for (const child of Array.from(el.childNodes)) {
      const res = walk(child);
      tagged += res.tagged;
      plain += res.plain;
    }
    return { tagged, plain };
  }

  let totalTagged = '';
  let totalPlain = '';
  for (const node of nodes) {
    const res = walk(node);
    totalTagged += res.tagged;
    totalPlain += res.plain;
  }

  return {
    text: totalTagged.trim(),
    plainText: totalPlain.replace(/ {2,}/g, ' ').trim(),
    tagTemplates,
    opaqueNodes,
  };
}

export function deserializeToFragment(
  translatedText: string,
  codec: SerializedInline,
  doc: Document,
  stripIds = true
): DocumentFragment {
  const fragment = doc.createDocumentFragment();
  const tokenRe = /(<t(\d+)>|<\/t(\d+)>|<x(\d+)\s*\/>)/g;

  const stack: Array<{ id: number; node: Element }> = [];
  const currentParent = (): Node => (stack.length > 0 ? stack[stack.length - 1].node : fragment);

  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRe.exec(translatedText)) !== null) {
    if (match.index > lastIndex) {
      const textChunk = translatedText.slice(lastIndex, match.index);
      currentParent().appendChild(doc.createTextNode(textChunk));
    }
    lastIndex = tokenRe.lastIndex;

    if (match[2] !== undefined) {
      // Opening <tN>
      const id = Number(match[2]);
      const template = codec.tagTemplates.get(id);
      if (template) {
        const cloned = template.cloneNode(false) as Element;
        if (stripIds && cloned.hasAttribute('id')) {
          cloned.removeAttribute('id');
        }
        currentParent().appendChild(cloned);
        stack.push({ id, node: cloned });
      }
    } else if (match[3] !== undefined) {
      // Closing </tN>
      const id = Number(match[3]);
      // Pop matching tag (or unwind to it safely if LLM swapped order)
      const stackIdx = [...stack].reverse().findIndex((item) => item.id === id);
      if (stackIdx !== -1) {
        const removeCount = stackIdx + 1;
        stack.splice(stack.length - removeCount, removeCount);
      }
    } else if (match[4] !== undefined) {
      // Self-closing opaque <xN/>
      const id = Number(match[4]);
      const opaque = codec.opaqueNodes.get(id);
      if (opaque) {
        const cloned = opaque.cloneNode(true);
        if (stripIds && cloned instanceof Element) {
          cloned.removeAttribute('id');
          cloned.querySelectorAll?.('[id]').forEach((el) => el.removeAttribute('id'));
        }
        currentParent().appendChild(cloned);
      }
    }
  }

  if (lastIndex < translatedText.length) {
    const trailing = translatedText.slice(lastIndex);
    // Strip any stray unclosed/malformed tag fragments if regex missed partial syntax
    currentParent().appendChild(doc.createTextNode(trailing));
  }

  return fragment;
}
