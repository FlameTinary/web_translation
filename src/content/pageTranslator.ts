import { shouldSkipText } from '../shared/langDetect';
import type {
  BilingualStyle,
  ErrorResponse,
  PageStateSnapshot,
  PageStatus,
  RuntimeMessage,
  TargetLang,
  TranslateBatchResponse,
  TranslationEngine,
  TranslationMode,
} from '../shared/types';
import {
  extractTranslatableBlocks,
  isInsideNavContainer,
  type TranslatableBlock,
} from './domExtractor';
import { ensurePageStyles, renderBlock, restoreBlock } from './domRenderer';

const MAX_BATCH_CHARS = 2500;
const BATCH_DEBOUNCE_MS = 80;
const MUTATION_DEBOUNCE_MS = 100;

export interface PageTranslatorOptions {
  onStateChange: (state: PageStateSnapshot) => void;
  onErrorToast: (
    message: string,
    opts: { isNoApiKey?: boolean; failedEngine?: TranslationEngine }
  ) => void;
}

export class PageTranslator {
  private doc: Document;
  private status: PageStatus = 'idle';
  private engine: TranslationEngine = 'microsoft';
  private profileKey = '';
  private mode: TranslationMode = 'bilingual';
  private targetLang: TargetLang = 'zh-CN';
  private bilingualStyle: BilingualStyle = 'inherit';
  private translateHeaderNav = false;
  private batchSize = 12;
  private concurrency = 3;
  private errorMessage: string | undefined;

  private sessionId = 0;
  private blocks: TranslatableBlock[] = [];
  private elementToBlock = new WeakMap<Element, Set<number>>();
  private blockByElement = new Map<Element, TranslatableBlock[]>();
  private queuedBlockIds = new Set<string>();
  private pendingQueue: TranslatableBlock[] = [];
  private inFlightCount = 0;
  private translatedCount = 0;

  private intersectionObserver: IntersectionObserver | null = null;
  private mutationObserver: MutationObserver | null = null;
  private batchTimer: ReturnType<typeof setTimeout> | null = null;
  private mutationTimer: ReturnType<typeof setTimeout> | null = null;
  private originalTitle: string | null = null;

  private options: PageTranslatorOptions;

  constructor(doc: Document, options: PageTranslatorOptions) {
    this.doc = doc;
    this.options = options;
  }

  configure(config: {
    engine: TranslationEngine;
    profileKey?: string;
    mode: TranslationMode;
    targetLang: TargetLang;
    bilingualStyle: BilingualStyle;
    translateHeaderNav?: boolean;
    batchSize: number;
    concurrency: number;
  }): void {
    const engineChanged = this.engine !== config.engine;
    const profileChanged =
      config.profileKey !== undefined &&
      this.profileKey !== '' &&
      this.profileKey !== config.profileKey;
    const langChanged = this.targetLang !== config.targetLang;
    const styleChanged = this.bilingualStyle !== config.bilingualStyle;
    const nextTranslateNav = config.translateHeaderNav ?? this.translateHeaderNav;
    const navSettingChanged = this.translateHeaderNav !== nextTranslateNav;
    const modeChanged = this.mode !== config.mode;

    this.engine = config.engine;
    if (config.profileKey !== undefined) {
      this.profileKey = config.profileKey;
    }
    this.targetLang = config.targetLang;
    this.bilingualStyle = config.bilingualStyle;
    this.translateHeaderNav = nextTranslateNav;
    this.batchSize = config.batchSize;
    this.concurrency = config.concurrency;

    if (styleChanged && (this.status === 'translated' || this.status === 'translating')) {
      ensurePageStyles(this.doc, this.bilingualStyle);
    }

    if (modeChanged) {
      this.switchMode(config.mode);
    } else {
      this.mode = config.mode;
    }

    const isActive =
      this.status === 'translated' || this.status === 'translating' || this.status === 'error';
    if (
      isActive &&
      (langChanged || engineChanged || (this.engine === 'ai' && profileChanged))
    ) {
      this.restore();
      void this.startTranslation();
    } else {
      if (isActive && navSettingChanged && !modeChanged) {
        this.applyNavVisibilityForCurrentMode();
      }
      this.emitState();
    }
  }

  setEngine(nextEngine: TranslationEngine): void {
    if (this.engine === nextEngine && this.status !== 'error') {
      return;
    }
    this.engine = nextEngine;
    if (this.status === 'translated' || this.status === 'translating' || this.status === 'error') {
      this.restore();
      void this.startTranslation();
    } else {
      this.emitState();
    }
  }

  getState(): PageStateSnapshot {
    return {
      status: this.status,
      engine: this.engine,
      mode: this.mode,
      translatedCount: this.translatedCount,
      totalCount: this.blocks.length,
      errorMessage: this.errorMessage,
      hostname: this.doc.location?.hostname ?? '',
    };
  }

  private emitState(): void {
    this.options.onStateChange(this.getState());
  }

  async toggle(): Promise<void> {
    if (this.status === 'translating' || this.status === 'translated') {
      this.restore();
      return;
    }
    await this.startTranslation();
  }

  private shouldSkipNav(): boolean {
    return this.mode === 'bilingual' && !this.translateHeaderNav;
  }

  private applyNavVisibilityForCurrentMode(): void {
    const skipNav = this.shouldSkipNav();
    for (const block of this.blocks) {
      if (skipNav && isInsideNavContainer(block.container)) {
        restoreBlock(block);
      } else if (block.translatedText) {
        renderBlock(block, this.mode, this.bilingualStyle);
      }
    }
    if (!skipNav) {
      this.scanAndObserve(this.doc.body);
      this.enqueueVisibleBlocksNow();
    }
  }

  switchMode(nextMode: TranslationMode): void {
    this.mode = nextMode;
    if (this.status === 'translated' || this.status === 'translating') {
      this.applyNavVisibilityForCurrentMode();
    }
    this.emitState();
  }

  async startTranslation(): Promise<void> {
    this.restoreInternal(false);
    this.sessionId += 1;
    const currentSession = this.sessionId;

    this.status = 'translating';
    this.errorMessage = undefined;
    ensurePageStyles(this.doc, this.bilingualStyle);

    this.scanAndObserve(this.doc.body);

    if (this.blocks.length === 0) {
      this.status = 'translated';
      this.emitState();
      return;
    }

    this.emitState();
    this.setupMutationObserver();

    // Translate page title asynchronously without blocking blocks
    void this.translateTitleIfNeeded(currentSession);

    // Enqueue immediately visible blocks sorted top-to-bottom
    this.enqueueVisibleBlocksNow();
  }

  restore(): void {
    this.restoreInternal(true);
  }

  private restoreInternal(emit: boolean): void {
    this.sessionId += 1;
    if (this.batchTimer) {
      clearTimeout(this.batchTimer);
      this.batchTimer = null;
    }
    if (this.mutationTimer) {
      clearTimeout(this.mutationTimer);
      this.mutationTimer = null;
    }

    this.intersectionObserver?.disconnect();
    this.intersectionObserver = null;
    this.mutationObserver?.disconnect();
    this.mutationObserver = null;

    for (const block of this.blocks) {
      restoreBlock(block);
    }

    if (this.originalTitle !== null) {
      this.doc.title = this.originalTitle;
      this.originalTitle = null;
    }

    this.blocks = [];
    this.elementToBlock = new WeakMap();
    this.blockByElement.clear();
    this.queuedBlockIds.clear();
    this.pendingQueue = [];
    this.inFlightCount = 0;
    this.translatedCount = 0;
    this.status = 'idle';
    this.errorMessage = undefined;

    if (emit) {
      this.emitState();
    }
  }

  private ensureIntersectionObserver(): IntersectionObserver | null {
    if (this.intersectionObserver) return this.intersectionObserver;
    if (typeof IntersectionObserver === 'undefined') return null;

    this.intersectionObserver = new IntersectionObserver(
      (entries) => {
        if (this.status !== 'translating' && this.status !== 'translated') return;
        const newlyVisible: TranslatableBlock[] = [];
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const associated = this.blockByElement.get(entry.target as Element);
          if (!associated) continue;
          for (const block of associated) {
            if (!block.translatedText && !this.queuedBlockIds.has(block.id)) {
              newlyVisible.push(block);
            }
          }
          this.intersectionObserver?.unobserve(entry.target);
        }
        if (newlyVisible.length > 0) {
          this.enqueueBlocks(newlyVisible);
        }
      },
      {
        rootMargin: '400px 0px 400px 0px',
        threshold: 0,
      }
    );

    return this.intersectionObserver;
  }

  private scanAndObserve(root: Element | null): void {
    if (!root) return;
    const found = extractTranslatableBlocks(root, this.targetLang, this.elementToBlock, {
      skipNavContainers: this.shouldSkipNav(),
    });
    if (found.length === 0) return;

    const io = this.ensureIntersectionObserver();
    for (const block of found) {
      this.blocks.push(block);
      const list = this.blockByElement.get(block.container) ?? [];
      list.push(block);
      this.blockByElement.set(block.container, list);
      io?.observe(block.container);
    }
  }

  private enqueueVisibleBlocksNow(): void {
    const win = this.doc.defaultView;
    const vh = win?.innerHeight ?? 900;
    const margin = 400;

    const visible: Array<{ block: TranslatableBlock; top: number }> = [];
    for (const block of this.blocks) {
      if (block.translatedText || this.queuedBlockIds.has(block.id)) continue;
      const rect = block.container.getBoundingClientRect();
      // In jsdom tests rects may all be 0x0; include them when IntersectionObserver isn't supported
      const isLayoutless = rect.width === 0 && rect.height === 0 && typeof IntersectionObserver === 'undefined';
      if (isLayoutless || (rect.bottom >= -margin && rect.top <= vh + margin)) {
        visible.push({ block, top: rect.top });
        this.intersectionObserver?.unobserve(block.container);
      }
    }

    visible.sort((a, b) => a.top - b.top);
    if (visible.length > 0) {
      this.enqueueBlocks(visible.map((v) => v.block));
    } else if (this.blocks.length > 0 && this.inFlightCount === 0) {
      // Nothing currently near viewport, mark translated for now; scroll will trigger more
      this.status = 'translated';
      this.emitState();
    }
  }

  private enqueueBlocks(items: TranslatableBlock[]): void {
    for (const block of items) {
      if (block.translatedText || this.queuedBlockIds.has(block.id)) continue;
      this.queuedBlockIds.add(block.id);
      this.pendingQueue.push(block);
    }

    if (this.status === 'translated') {
      this.status = 'translating';
      this.emitState();
    }

    this.scheduleFlush();
  }

  private scheduleFlush(): void {
    if (this.batchTimer) return;
    this.batchTimer = setTimeout(() => {
      this.batchTimer = null;
      this.pumpQueue();
    }, BATCH_DEBOUNCE_MS);
  }

  private pumpQueue(): void {
    const activeSession = this.sessionId;
    while (this.inFlightCount < this.concurrency && this.pendingQueue.length > 0) {
      const batch: TranslatableBlock[] = [];
      let charSum = 0;

      while (
        batch.length < this.batchSize &&
        this.pendingQueue.length > 0 &&
        (batch.length === 0 || charSum + this.pendingQueue[0].codec.text.length <= MAX_BATCH_CHARS)
      ) {
        const next = this.pendingQueue.shift()!;
        batch.push(next);
        charSum += next.codec.text.length;
      }

      if (batch.length > 0) {
        void this.processBatch(batch, activeSession);
      }
    }
  }

  private async processBatch(batch: TranslatableBlock[], activeSession: number): Promise<void> {
    this.inFlightCount += 1;
    try {
      const response = (await chrome.runtime.sendMessage({
        type: 'TRANSLATE_BATCH',
        items: batch.map((b) => b.codec.text),
        targetLang: this.targetLang,
        requestId: `${activeSession}-${Date.now()}`,
      } satisfies RuntimeMessage)) as TranslateBatchResponse | ErrorResponse | undefined;

      if (activeSession !== this.sessionId) return;

      if (!response || !response.ok) {
        const errMsg = response?.error || '翻译服务无响应，请稍后重试';
        const isNoKey = response?.code === 'NO_API_KEY' || response?.code === 'INVALID_CONFIG';
        this.errorMessage = errMsg;
        this.status = 'error';
        for (const b of batch) {
          this.queuedBlockIds.delete(b.id);
        }
        this.options.onErrorToast(errMsg, {
          isNoApiKey: isNoKey,
          failedEngine: response?.failedEngine ?? this.engine,
        });
        this.emitState();
        return;
      }

      for (let i = 0; i < batch.length; i++) {
        const block = batch[i];
        const translated = response.translations[i];
        if (typeof translated === 'string' && translated.trim().length > 0) {
          block.translatedText = translated;
          renderBlock(block, this.mode, this.bilingualStyle);
          this.translatedCount += 1;
        }
      }
    } catch (err) {
      if (activeSession !== this.sessionId) return;
      const errMsg = err instanceof Error ? err.message : '翻译通信失败';
      this.errorMessage = errMsg;
      this.status = 'error';
      for (const b of batch) {
        this.queuedBlockIds.delete(b.id);
      }
      this.options.onErrorToast(errMsg, {
        isNoApiKey: false,
        failedEngine: this.engine,
      });
      this.emitState();
      return;
    } finally {
      this.inFlightCount -= 1;
      if (activeSession === this.sessionId) {
        if (this.pendingQueue.length > 0 && this.status !== 'error') {
          this.pumpQueue();
        } else if (this.inFlightCount === 0 && this.status === 'translating') {
          this.status = 'translated';
          this.emitState();
        } else {
          this.emitState();
        }
      }
    }
  }

  private async translateTitleIfNeeded(activeSession: number): Promise<void> {
    const rawTitle = this.doc.title?.trim();
    if (!rawTitle || shouldSkipText(rawTitle, this.targetLang)) return;

    this.originalTitle = this.doc.title;
    try {
      const response = (await chrome.runtime.sendMessage({
        type: 'TRANSLATE_BATCH',
        items: [rawTitle],
        targetLang: this.targetLang,
        requestId: `${activeSession}-title`,
      } satisfies RuntimeMessage)) as TranslateBatchResponse | ErrorResponse | undefined;

      if (activeSession !== this.sessionId || !response || !response.ok) return;
      const translated = response.translations[0]?.trim();
      if (translated) {
        this.doc.title = translated;
      }
    } catch {
      // Non-critical if title translation fails
    }
  }

  private setupMutationObserver(): void {
    if (this.mutationObserver || typeof MutationObserver === 'undefined') return;

    const pendingRoots = new Set<Element>();
    this.mutationObserver = new MutationObserver((mutations) => {
      if (this.status !== 'translating' && this.status !== 'translated') return;

      for (const m of mutations) {
        if (m.type === 'childList') {
          if (m.target instanceof Element) {
            if (m.target.closest('[data-wt-ignore="true"], #wt-floating-root')) continue;
          }
          for (const added of Array.from(m.addedNodes)) {
            if (added instanceof Element) {
              if (added.id === 'wt-floating-root' || added.hasAttribute('data-wt-ignore')) continue;
              pendingRoots.add(added);
            }
          }
          continue;
        }

        if (m.type === 'attributes' && m.target instanceof Element) {
          const target = m.target;
          if (target === this.doc.body || target === this.doc.documentElement) continue;
          if (target.closest('[data-wt-ignore="true"], #wt-floating-root')) continue;

          if (m.attributeName === 'aria-expanded') {
            const controlsId = target.getAttribute('aria-controls');
            if (controlsId) {
              const controlled = this.doc.getElementById(controlsId);
              if (controlled) {
                pendingRoots.add(controlled);
              }
            }
            if (target.parentElement && target.parentElement !== this.doc.body) {
              pendingRoots.add(target.parentElement);
            }
          } else {
            pendingRoots.add(target);
          }
        }
      }

      if (pendingRoots.size === 0) return;

      if (this.mutationTimer) clearTimeout(this.mutationTimer);
      this.mutationTimer = setTimeout(() => {
        this.mutationTimer = null;
        if (this.status !== 'translating' && this.status !== 'translated') {
          pendingRoots.clear();
          return;
        }
        const connected = Array.from(pendingRoots).filter((el) => el.isConnected);
        pendingRoots.clear();

        const topRoots = connected.filter(
          (el) => !connected.some((other) => other !== el && other.contains(el))
        );
        for (const root of topRoots) {
          this.scanAndObserve(root);
        }
        this.enqueueVisibleBlocksNow();
      }, MUTATION_DEBOUNCE_MS);
    });

    this.mutationObserver.observe(this.doc.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: [
        'class',
        'style',
        'hidden',
        'aria-hidden',
        'aria-expanded',
        'open',
        'data-state',
        'data-open',
        'data-active',
        'data-visible',
      ],
    });
  }
}
