import { stripInlineTags } from '../shared/langDetect';
import type { BilingualStyle, TranslationMode } from '../shared/types';
import type { TranslatableBlock } from './domExtractor';
import { deserializeToFragment } from './inlineCodec';

const STYLE_ELEMENT_ID = 'wt-page-styles';

const INLINE_BILINGUAL_TAGS = new Set([
  'BUTTON',
  'A',
  'LABEL',
  'LEGEND',
  'DT',
  'TH',
  'TD',
  'SUMMARY',
  'SPAN',
  'STRONG',
  'EM',
  'B',
]);

const FORCE_BLOCK_TAGS = new Set(['P', 'BLOCKQUOTE', 'DD', 'FIGCAPTION']);
const HEADING_TAGS = new Set(['H1', 'H2', 'H3', 'H4', 'H5', 'H6']);
const OPAQUE_TRAILING_TAGS = new Set(['SVG', 'IMG', 'BR', 'WBR', 'INPUT']);

export function ensurePageStyles(doc: Document, bilingualStyle: BilingualStyle): void {
  doc.documentElement.setAttribute('data-wt-bilingual-style', bilingualStyle);

  if (doc.getElementById(STYLE_ELEMENT_ID)) return;

  const style = doc.createElement('style');
  style.id = STYLE_ELEMENT_ID;
  style.setAttribute('data-wt-ignore', 'true');
  style.textContent = `
    .wt-trans {
      font-family: inherit;
      font-size: inherit;
      line-height: inherit;
      color: inherit;
    }
    .wt-trans-inline {
      display: inline;
      margin-left: 0.38em;
    }
    .wt-trans-block {
      display: block;
      margin-top: 0.35em;
    }
    html[data-wt-bilingual-style="muted"] .wt-trans-bilingual {
      opacity: 0.78;
    }
    html[data-wt-bilingual-style="border"] .wt-trans-block {
      border-left: 3px solid #f45b78;
      padding-left: 0.65em;
    }
    html[data-wt-bilingual-style="border"] .wt-trans-inline {
      border-bottom: 1.5px solid rgba(244, 91, 120, 0.5);
    }
    html[data-wt-bilingual-style="underline"] .wt-trans-bilingual {
      text-decoration: underline dashed rgba(244, 91, 120, 0.6);
      text-underline-offset: 4px;
    }
  `;

  (doc.head || doc.documentElement).appendChild(style);
}

function normalizeForComparison(raw: string): string {
  return stripInlineTags(raw)
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/^[\s\p{P}\p{S}]+|[\s\p{P}\p{S}]+$/gu, '')
    .trim();
}

export function isEffectivelyIdentical(originalPlain: string, translatedTagged: string): boolean {
  const normOrig = normalizeForComparison(originalPlain);
  const normTrans = normalizeForComparison(translatedTagged);
  return Boolean(normOrig) && normOrig === normTrans;
}

function isHeadingWrapped(el: Element): boolean {
  try {
    const win = el.ownerDocument?.defaultView;
    if (!win) return false;
    const rect = el.getBoundingClientRect();
    const lineHeight = parseFloat(win.getComputedStyle(el).lineHeight);
    if (rect.height > 0 && lineHeight > 0 && rect.height > lineHeight * 1.55) {
      return true;
    }
  } catch {
    // Ignore in layoutless test environments
  }
  return false;
}

function isHorizontalListItem(el: Element): boolean {
  try {
    const win = el.ownerDocument?.defaultView;
    if (!win) return false;
    const display = win.getComputedStyle(el).display;
    if (display === 'inline' || display === 'inline-block' || display === 'inline-flex') {
      return true;
    }
    const parent = el.parentElement;
    if (parent) {
      const parentStyle = win.getComputedStyle(parent);
      if (
        (parentStyle.display === 'flex' || parentStyle.display === 'inline-flex') &&
        parentStyle.flexDirection !== 'column'
      ) {
        return true;
      }
    }
  } catch {
    // Ignore
  }
  return false;
}

export function isInlineBilingualTarget(el: Element, plainText: string): boolean {
  const trimmed = plainText.trim();
  if (trimmed.includes('\n')) return false;

  const tag = el.tagName.toUpperCase();
  if (FORCE_BLOCK_TAGS.has(tag)) {
    return false;
  }

  if (HEADING_TAGS.has(tag)) {
    if (trimmed.length > 32 || isHeadingWrapped(el)) {
      return false;
    }
    return true;
  }

  if (tag === 'LI') {
    return trimmed.length <= 36 && isHorizontalListItem(el);
  }

  if (INLINE_BILINGUAL_TAGS.has(tag)) {
    return trimmed.length <= 60;
  }

  return trimmed.length <= 32;
}

function findLastTextBearingNode(nodes: Node[]): Node | undefined {
  for (let i = nodes.length - 1; i >= 0; i--) {
    const node = nodes[i];
    if (node.nodeType === Node.TEXT_NODE) {
      if (node.textContent?.trim()) return node;
      continue;
    }
    if (node.nodeType === Node.ELEMENT_NODE) {
      const el = node as Element;
      if (OPAQUE_TRAILING_TAGS.has(el.tagName.toUpperCase())) continue;
      if (el.textContent?.trim()) return node;
    }
  }
  return nodes[nodes.length - 1];
}

function clearRenderedNodes(block: TranslatableBlock): void {
  for (const node of block.renderedElements) {
    if (node.parentNode) {
      node.parentNode.removeChild(node);
    }
  }
  block.renderedElements = [];
}

function ensureOriginalNodesAttached(block: TranslatableBlock): void {
  const { container, originalNodes, insertBeforeNode } = block;
  if (originalNodes.length === 0) return;

  const anchor =
    insertBeforeNode && insertBeforeNode.parentNode === container ? insertBeforeNode : null;

  for (const node of originalNodes) {
    if (node.parentNode !== container) {
      container.insertBefore(node, anchor);
    }
  }
}

export function renderBlock(
  block: TranslatableBlock,
  mode: TranslationMode,
  bilingualStyle: BilingualStyle
): void {
  if (!block.translatedText) return;

  const doc = block.container.ownerDocument;
  ensurePageStyles(doc, bilingualStyle);

  // Reset previous translation artifacts & make sure originals are back in place before re-rendering
  clearRenderedNodes(block);
  ensureOriginalNodesAttached(block);

  // Suppress identical/duplicate translations (e.g., brand names like "AcmeCorp")
  if (isEffectivelyIdentical(block.codec.plainText, block.translatedText)) {
    block.modeRendered = mode;
    return;
  }

  const anchor =
    block.insertBeforeNode && block.insertBeforeNode.parentNode === block.container
      ? block.insertBeforeNode
      : null;

  if (mode === 'bilingual') {
    const inline = isInlineBilingualTarget(block.container, block.codec.plainText);
    const wrapper = doc.createElement('span');
    wrapper.className = `wt-trans wt-trans-bilingual ${inline ? 'wt-trans-inline' : 'wt-trans-block'}`;
    wrapper.setAttribute('data-wt-ignore', 'true');

    const frag = deserializeToFragment(block.translatedText, block.codec, doc, true);
    wrapper.appendChild(frag);

    const refNode = inline
      ? findLastTextBearingNode(block.originalNodes)
      : block.originalNodes[block.originalNodes.length - 1];

    if (refNode && refNode.parentNode === block.container) {
      block.container.insertBefore(wrapper, refNode.nextSibling);
    } else {
      block.container.insertBefore(wrapper, anchor);
    }

    block.renderedElements = [wrapper];
    block.modeRendered = 'bilingual';
    return;
  }

  // Replace mode: detach originalNodes and insert translated fragment nodes directly at exact anchor
  const frag = deserializeToFragment(block.translatedText, block.codec, doc, false);
  const insertedNodes = Array.from(frag.childNodes);

  const firstOriginal = block.originalNodes[0];
  const insertTarget =
    firstOriginal && firstOriginal.parentNode === block.container ? firstOriginal : anchor;

  for (const newNode of insertedNodes) {
    block.container.insertBefore(newNode, insertTarget);
  }

  for (const orig of block.originalNodes) {
    if (orig.parentNode === block.container) {
      block.container.removeChild(orig);
    }
  }

  block.renderedElements = insertedNodes;
  block.modeRendered = 'replace';
}

export function restoreBlock(block: TranslatableBlock): void {
  clearRenderedNodes(block);
  ensureOriginalNodesAttached(block);
  block.modeRendered = undefined;
}
