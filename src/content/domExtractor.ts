import { shouldSkipText } from '../shared/langDetect';
import type { TargetLang } from '../shared/types';
import {
  serializeInlineNodes,
  shouldSkipInlineElement,
  SKIP_COMPLETELY_TAGS,
  type SerializedInline,
} from './inlineCodec';

export interface TranslatableBlock {
  id: string;
  container: Element;
  originalNodes: Node[];
  insertBeforeNode: Node | null;
  codec: SerializedInline;
  translatedText?: string;
  renderedElements: Node[];
  modeRendered?: 'bilingual' | 'replace';
}

const BLOCK_TAGS = new Set([
  'ADDRESS',
  'ARTICLE',
  'ASIDE',
  'BLOCKQUOTE',
  'BUTTON',
  'DD',
  'DETAILS',
  'DIALOG',
  'DIV',
  'DL',
  'DT',
  'FIELDSET',
  'FIGCAPTION',
  'FIGURE',
  'FOOTER',
  'FORM',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'HEADER',
  'HR',
  'LI',
  'MAIN',
  'MENU',
  'NAV',
  'OL',
  'P',
  'PRE',
  'SECTION',
  'SUMMARY',
  'TABLE',
  'TBODY',
  'TD',
  'TFOOT',
  'TH',
  'THEAD',
  'TR',
  'UL',
]);

const IGNORED_TAGS = new Set([
  'AUDIO',
  'BASE',
  'CANVAS',
  'CODE',
  'COL',
  'COLGROUP',
  'EMBED',
  'HEAD',
  'HR',
  'IFRAME',
  'IMG',
  'INPUT',
  'KBD',
  'LINK',
  'MATH',
  'META',
  'NOSCRIPT',
  'OBJECT',
  'OPTION',
  'PARAM',
  'PRE',
  'SAMP',
  'SCRIPT',
  'SELECT',
  'SOURCE',
  'STYLE',
  'SVG',
  'TEMPLATE',
  'TEXTAREA',
  'TITLE',
  'TRACK',
  'VAR',
  'VIDEO',
]);

let blockCounter = 0;

export function isExcludedInlineChild(node: Node): boolean {
  if (node.nodeType !== Node.ELEMENT_NODE) return false;
  const el = node as Element;
  if (SKIP_COMPLETELY_TAGS.has(el.tagName.toUpperCase())) return true;
  return shouldSkipInlineElement(el);
}

export function isIgnoredElement(el: Element): boolean {
  if (el.id === 'wt-floating-root') return true;
  if (IGNORED_TAGS.has(el.tagName.toUpperCase())) return true;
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

function isBlockElement(node: Node): node is Element {
  if (node.nodeType !== Node.ELEMENT_NODE) return false;
  const el = node as Element;
  if (BLOCK_TAGS.has(el.tagName.toUpperCase())) return true;

  try {
    const win = el.ownerDocument?.defaultView;
    if (win) {
      const display = win.getComputedStyle(el).display;
      if (
        display === 'block' ||
        display === 'flex' ||
        display === 'grid' ||
        display === 'list-item' ||
        display === 'table' ||
        display === 'table-row'
      ) {
        return true;
      }
    }
  } catch {
    // Ignore
  }
  return false;
}

function containsBlockDescendant(el: Element): boolean {
  for (const child of Array.from(el.children)) {
    if (isIgnoredElement(child)) continue;
    if (isBlockElement(child) || containsBlockDescendant(child)) {
      return true;
    }
  }
  return false;
}

function makeSliceKey(container: Element, sliceIndex: number): string {
  const existing = container.getAttribute('data-wt-block-key');
  if (existing) return `${existing}:${sliceIndex}`;
  const key = `b${++blockCounter}`;
  return `${key}:${sliceIndex}`;
}

export interface ExtractOptions {
  skipNavContainers?: boolean;
}

export function isNavContainer(el: Element): boolean {
  const tag = el.tagName.toUpperCase();
  if (tag === 'HEADER' || tag === 'NAV') return true;
  const role = el.getAttribute('role');
  return role === 'navigation' || role === 'banner';
}

export function isInsideNavContainer(el: Element): boolean {
  return Boolean(el.closest('header, nav, [role="navigation"], [role="banner"]'));
}

function hasDirectNonWhitespaceText(el: Element): boolean {
  for (const child of Array.from(el.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE && child.textContent?.trim()) {
      return true;
    }
  }
  return false;
}

function isFlexOrGridContainer(el: Element): boolean {
  try {
    const win = el.ownerDocument?.defaultView;
    if (win) {
      const display = win.getComputedStyle(el).display;
      return (
        display === 'flex' ||
        display === 'inline-flex' ||
        display === 'grid' ||
        display === 'inline-grid'
      );
    }
  } catch {
    // Ignore
  }
  return false;
}

export function extractTranslatableBlocks(
  root: Element | Document,
  targetLang: TargetLang,
  seenBlocks: WeakMap<Element, Set<number>>,
  options?: ExtractOptions
): TranslatableBlock[] {
  const extracted: TranslatableBlock[] = [];
  const startNode: Element | null =
    root.nodeType === Node.DOCUMENT_NODE
      ? (root as Document).body
      : (root as Element);

  if (!startNode) return extracted;
  if (options?.skipNavContainers && isInsideNavContainer(startNode)) {
    return extracted;
  }

  function recordSlice(
    container: Element,
    sliceNodes: Node[],
    insertBeforeNode: Node | null,
    sliceIndex: number
  ): void {
    if (sliceNodes.length === 0) return;

    let seenSet = seenBlocks.get(container);
    if (seenSet?.has(sliceIndex)) return;

    const codec = serializeInlineNodes(sliceNodes);
    if (!codec.plainText || shouldSkipText(codec.text, targetLang)) {
      return;
    }

    if (!seenSet) {
      seenSet = new Set();
      seenBlocks.set(container, seenSet);
    }
    seenSet.add(sliceIndex);

    extracted.push({
      id: makeSliceKey(container, sliceIndex),
      container,
      originalNodes: [...sliceNodes],
      insertBeforeNode,
      codec,
      renderedElements: [],
    });
  }

  function visit(el: Element): void {
    if (isIgnoredElement(el)) return;
    if (options?.skipNavContainers && isNavContainer(el)) return;

    const hasBlockChildren = Array.from(el.children).some(
      (child) => !isIgnoredElement(child) && (isBlockElement(child) || containsBlockDescendant(child))
    );

    if (!hasBlockChildren) {
      const elementChildren = Array.from(el.children).filter((c) => !isIgnoredElement(c));
      const directText = hasDirectNonWhitespaceText(el);

      // Rule A: Flex/grid containers with child elements (badges, icon+label buttons) -> descend to preserve flex layout
      if (!directText && elementChildren.length > 0 && isFlexOrGridContainer(el)) {
        for (const child of elementChildren) {
          visit(child);
        }
        return;
      }

      // Rule B: Single-child wrapper (e.g. <div><a class="btn">Join</a></div>, <li><a>Link</a></li>) -> descend so we don't clone styled boxes
      const tagUpper = el.tagName.toUpperCase();
      const keepSemanticWrapper = tagUpper === 'P' || /^H[1-6]$/.test(tagUpper);
      if (!directText && !keepSemanticWrapper && elementChildren.length === 1) {
        visit(elementChildren[0]);
        return;
      }

      // Atomic leaf block (or inline-only container)
      const nodes = Array.from(el.childNodes).filter((n) => !isExcludedInlineChild(n));
      recordSlice(el, nodes, null, 0);
      return;
    }

    // Container has block children: collect inline slices between block children (e.g. <li>Text <ul>...</ul></li>)
    let currentSlice: Node[] = [];
    let sliceIndex = 0;

    for (const child of Array.from(el.childNodes)) {
      if (isExcludedInlineChild(child)) {
        if (currentSlice.length > 0) {
          recordSlice(el, currentSlice, child, sliceIndex++);
          currentSlice = [];
        }
        continue;
      }

      const childIsBlock =
        child.nodeType === Node.ELEMENT_NODE &&
        (isBlockElement(child) || containsBlockDescendant(child as Element));

      if (childIsBlock) {
        if (currentSlice.length > 0) {
          recordSlice(el, currentSlice, child, sliceIndex++);
          currentSlice = [];
        }
        visit(child as Element);
      } else {
        currentSlice.push(child);
      }
    }

    if (currentSlice.length > 0) {
      recordSlice(el, currentSlice, null, sliceIndex);
    }
  }

  visit(startNode);
  return extracted;
}
