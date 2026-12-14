import type { PageStateSnapshot, TranslationEngine, TranslationMode } from '../shared/types';

export interface FloatingBallCallbacks {
  onToggleTranslate: () => void;
  onSelectMode: (mode: TranslationMode) => void;
  onSelectEngine: (engine: TranslationEngine) => void;
  onSwitchToMicrosoft: () => void;
  onHideOnSite: () => void;
  onOpenSettings: () => void;
  onPositionCommit: (topPercent: number) => void;
}

const HOST_ID = 'wt-floating-root';

const SHADOW_STYLES = `
  :host {
    all: initial;
    position: fixed;
    right: 0;
    z-index: 2147483647;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "PingFang SC", "Microsoft YaHei", sans-serif;
    user-select: none;
    pointer-events: none;
  }

  .wt-wrap {
    position: relative;
    display: flex;
    align-items: center;
    padding-right: 12px;
    padding-left: 16px;
    pointer-events: auto;
  }

  .wt-ball {
    position: relative;
    width: 40px;
    height: 40px;
    border-radius: 9999px;
    border: 1.5px solid rgba(255, 255, 255, 0.85);
    background: linear-gradient(135deg, #ff708c 0%, #f14a6a 100%);
    color: #ffffff;
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    box-shadow: 0 6px 18px rgba(241, 74, 106, 0.34), 0 2px 6px rgba(0, 0, 0, 0.14);
    transition: transform 0.18s ease, box-shadow 0.18s ease;
    padding: 0;
    outline: none;
    touch-action: none;
  }

  .wt-ball:hover {
    transform: scale(1.06);
    box-shadow: 0 8px 22px rgba(241, 74, 106, 0.44), 0 3px 8px rgba(0, 0, 0, 0.18);
  }

  .wt-ball:active {
    transform: scale(0.96);
  }

  .wt-ball.is-dragging {
    cursor: grabbing;
    transform: scale(1.08);
  }

  .wt-icon {
    width: 21px;
    height: 21px;
    display: block;
    pointer-events: none;
  }

  .wt-spinner {
    position: absolute;
    inset: -3px;
    width: 46px;
    height: 46px;
    pointer-events: none;
    opacity: 0;
    transition: opacity 0.15s ease;
  }

  .wt-ball[data-status="translating"] .wt-spinner {
    opacity: 1;
    animation: wt-spin 0.9s linear infinite;
  }

  @keyframes wt-spin {
    from { transform: rotate(0deg); }
    to { transform: rotate(360deg); }
  }

  .wt-badge {
    position: absolute;
    right: -2px;
    bottom: -2px;
    width: 16px;
    height: 16px;
    border-radius: 9999px;
    border: 1.5px solid #ffffff;
    display: none;
    align-items: center;
    justify-content: center;
    font-size: 10px;
    font-weight: 700;
    line-height: 1;
    color: #ffffff;
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.2);
    pointer-events: none;
  }

  .wt-ball[data-status="translated"] .wt-badge {
    display: flex;
    background: #22c55e;
  }

  .wt-ball[data-status="error"] .wt-badge {
    display: flex;
    background: #ef4444;
  }

  .wt-menu {
    position: absolute;
    right: 60px;
    top: 50%;
    transform: translateY(-50%) translateX(8px);
    width: 214px;
    background: rgba(255, 255, 255, 0.98);
    backdrop-filter: blur(12px);
    border: 1px solid rgba(15, 23, 42, 0.09);
    border-radius: 12px;
    box-shadow: 0 12px 32px rgba(15, 23, 42, 0.16);
    padding: 10px;
    opacity: 0;
    visibility: hidden;
    pointer-events: none;
    transition: opacity 0.16s ease, transform 0.16s ease, visibility 0.16s ease;
    color: #1e293b;
  }

  /* Transparent hover bridge between menu and ball */
  .wt-menu::after {
    content: "";
    position: absolute;
    top: 0;
    right: -18px;
    width: 18px;
    height: 100%;
  }

  .wt-wrap:hover .wt-menu,
  .wt-wrap:focus-within .wt-menu {
    opacity: 1;
    visibility: visible;
    pointer-events: auto;
    transform: translateY(-50%) translateX(0);
  }

  .wt-wrap.is-dragging .wt-menu {
    opacity: 0 !important;
    visibility: hidden !important;
    pointer-events: none !important;
  }

  .wt-menu-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 11px;
    font-weight: 600;
    color: #64748b;
    margin-bottom: 7px;
    padding: 0 2px;
  }

  .wt-status-pill {
    font-size: 10px;
    padding: 1px 6px;
    border-radius: 999px;
    background: #f1f5f9;
    color: #475569;
  }

  .wt-status-pill.is-done {
    background: #dcfce7;
    color: #15803d;
  }

  .wt-mode-group {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 4px;
    background: #f1f5f9;
    padding: 3px;
    border-radius: 8px;
    margin-bottom: 8px;
  }

  .wt-mode-btn {
    border: none;
    background: transparent;
    color: #475569;
    font-size: 12px;
    font-weight: 500;
    padding: 5px 6px;
    border-radius: 6px;
    cursor: pointer;
    transition: all 0.15s ease;
  }

  .wt-mode-btn:hover {
    color: #0f172a;
  }

  .wt-mode-btn.is-active {
    background: #ffffff;
    color: #e11d48;
    font-weight: 600;
    box-shadow: 0 1px 3px rgba(15, 23, 42, 0.1);
  }

  .wt-engine-label {
    font-size: 11px;
    color: #64748b;
    font-weight: 600;
    margin: 2px 2px 5px;
  }

  .wt-engine-group {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 4px;
    margin-bottom: 8px;
  }

  .wt-engine-btn {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    border: 1px solid #e2e8f0;
    background: #f8fafc;
    color: #475569;
    font-size: 11px;
    font-weight: 500;
    padding: 5px 4px;
    border-radius: 7px;
    cursor: pointer;
    transition: all 0.15s ease;
  }

  .wt-engine-btn:hover {
    background: #ffffff;
    color: #0f172a;
    border-color: #cbd5e1;
  }

  .wt-engine-btn.is-active {
    background: #fff1f3;
    border-color: #f45b78;
    color: #e11d48;
    font-weight: 600;
  }

  .wt-engine-ico {
    width: 14px;
    height: 14px;
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }

  .wt-menu-actions {
    display: flex;
    flex-direction: column;
    gap: 2px;
    border-top: 1px solid #f1f5f9;
    padding-top: 6px;
  }

  .wt-action-btn {
    display: flex;
    align-items: center;
    justify-content: space-between;
    width: 100%;
    border: none;
    background: transparent;
    color: #334155;
    font-size: 12px;
    padding: 6px 8px;
    border-radius: 7px;
    cursor: pointer;
    text-align: left;
  }

  .wt-action-btn:hover {
    background: #f8fafc;
    color: #0f172a;
  }

  .wt-toast {
    position: absolute;
    right: 62px;
    top: 50%;
    transform: translateY(-50%);
    min-width: 230px;
    max-width: 340px;
    background: #0f172a;
    color: #f8fafc;
    font-size: 12px;
    line-height: 1.45;
    padding: 9px 12px;
    border-radius: 10px;
    box-shadow: 0 10px 28px rgba(15, 23, 42, 0.28);
    display: none;
    align-items: center;
    gap: 7px;
    pointer-events: auto;
  }

  .wt-toast.is-visible {
    display: flex;
  }

  .wt-toast-text {
    flex: 1;
    word-break: break-word;
  }

  .wt-toast-cta {
    border: none;
    background: #f45b78;
    color: #ffffff;
    font-size: 11px;
    font-weight: 600;
    padding: 4px 8px;
    border-radius: 6px;
    cursor: pointer;
    white-space: nowrap;
  }

  .wt-toast-ms {
    border: none;
    background: #0ea5e9;
    color: #ffffff;
    font-size: 11px;
    font-weight: 600;
    padding: 4px 8px;
    border-radius: 6px;
    cursor: pointer;
    white-space: nowrap;
  }

  .wt-toast-close {
    border: none;
    background: transparent;
    color: #94a3b8;
    cursor: pointer;
    font-size: 14px;
    padding: 0 2px;
    line-height: 1;
  }
`;

export class FloatingBallUI {
  private doc: Document;
  private callbacks: FloatingBallCallbacks;
  private host: HTMLDivElement | null = null;
  private wrap: HTMLDivElement | null = null;
  private button: HTMLButtonElement | null = null;
  private badge: HTMLSpanElement | null = null;
  private statusPill: HTMLSpanElement | null = null;
  private bilingualBtn: HTMLButtonElement | null = null;
  private replaceBtn: HTMLButtonElement | null = null;
  private engineBtns: Map<TranslationEngine, HTMLButtonElement> = new Map();
  private toastEl: HTMLDivElement | null = null;
  private toastTextEl: HTMLSpanElement | null = null;
  private toastCtaEl: HTMLButtonElement | null = null;
  private toastSwitchMsEl: HTMLButtonElement | null = null;

  private topPercent = 45;
  private visible = true;
  private toastTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(doc: Document, callbacks: FloatingBallCallbacks) {
    this.doc = doc;
    this.callbacks = callbacks;
  }

  mount(topPercent: number, visible: boolean): void {
    this.topPercent = Math.min(92, Math.max(8, topPercent));
    this.visible = visible;

    if (!this.host) {
      this.createDom();
    }
    this.applyVisibility();
    this.applyPosition();
  }

  setVisible(visible: boolean): void {
    this.visible = visible;
    if (visible && !this.host) {
      this.createDom();
    }
    this.applyVisibility();
  }

  setTopPercent(topPercent: number): void {
    this.topPercent = Math.min(92, Math.max(8, topPercent));
    this.applyPosition();
  }

  updateState(state: PageStateSnapshot): void {
    if (!this.button || !this.badge || !this.statusPill) return;

    this.button.setAttribute('data-status', state.status);

    if (state.status === 'translated') {
      this.badge.textContent = '✓';
      this.statusPill.textContent = '已译';
      this.statusPill.className = 'wt-status-pill is-done';
      this.button.title = '点击还原网页原文';
    } else if (state.status === 'translating') {
      this.badge.textContent = '';
      this.statusPill.textContent =
        state.totalCount > 0 ? `${state.translatedCount}/${state.totalCount}` : '翻译中';
      this.statusPill.className = 'wt-status-pill';
      this.button.title = '翻译中，点击取消并还原';
    } else if (state.status === 'error') {
      this.badge.textContent = '!';
      this.statusPill.textContent = '出错';
      this.statusPill.className = 'wt-status-pill';
      this.button.title = state.errorMessage || '翻译出错，点击重试';
    } else {
      this.badge.textContent = '';
      this.statusPill.textContent = '未翻译';
      this.statusPill.className = 'wt-status-pill';
      this.button.title = '点击翻译当前网页 (Alt+T)';
    }

    this.bilingualBtn?.classList.toggle('is-active', state.mode === 'bilingual');
    this.replaceBtn?.classList.toggle('is-active', state.mode === 'replace');
    for (const [engine, btn] of this.engineBtns.entries()) {
      btn.classList.toggle('is-active', state.engine === engine);
    }
  }

  showToast(
    message: string,
    opts?: { showSettingsAction?: boolean; showSwitchMicrosoft?: boolean }
  ): void {
    if (!this.toastEl || !this.toastTextEl || !this.toastCtaEl || !this.toastSwitchMsEl) return;
    this.toastTextEl.textContent = message;
    this.toastCtaEl.style.display = opts?.showSettingsAction ? 'inline-block' : 'none';
    this.toastSwitchMsEl.style.display = opts?.showSwitchMicrosoft ? 'inline-block' : 'none';
    this.toastEl.classList.add('is-visible');

    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => {
      this.hideToast();
    }, 6500);
  }

  hideToast(): void {
    if (this.toastTimer) {
      clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }
    this.toastEl?.classList.remove('is-visible');
  }

  private applyVisibility(): void {
    if (!this.host) return;
    this.host.style.display = this.visible ? 'block' : 'none';
  }

  private applyPosition(): void {
    if (!this.host) return;
    this.host.style.top = `${this.topPercent}%`;
    this.host.style.transform = 'translateY(-50%)';
  }

  private createDom(): void {
    const existing = this.doc.getElementById(HOST_ID);
    if (existing) existing.remove();

    const host = this.doc.createElement('div');
    host.id = HOST_ID;
    host.setAttribute('data-wt-ignore', 'true');
    const shadow = host.attachShadow({ mode: 'open' });

    const style = this.doc.createElement('style');
    style.textContent = SHADOW_STYLES;
    shadow.appendChild(style);

    const wrap = this.doc.createElement('div');
    wrap.className = 'wt-wrap';

    // Quick Menu
    const menu = this.doc.createElement('div');
    menu.className = 'wt-menu';
    menu.innerHTML = `
      <div class="wt-menu-header">
        <span>智译网页</span>
        <span class="wt-status-pill">未翻译</span>
      </div>
      <div class="wt-mode-group">
        <button type="button" class="wt-mode-btn is-active" data-mode="bilingual">双语对照</button>
        <button type="button" class="wt-mode-btn" data-mode="replace">直接替换</button>
      </div>
      <div class="wt-engine-label">翻译引擎</div>
      <div class="wt-engine-group">
        <button type="button" class="wt-engine-btn is-active" data-engine="microsoft" title="微软翻译">
          <span class="wt-engine-ico">
            <svg viewBox="0 0 16 16" width="13" height="13">
              <rect x="1" y="1" width="6.3" height="6.3" rx="0.8" fill="#f25022"/>
              <rect x="8.7" y="1" width="6.3" height="6.3" rx="0.8" fill="#7fba00"/>
              <rect x="1" y="8.7" width="6.3" height="6.3" rx="0.8" fill="#00a4ef"/>
              <rect x="8.7" y="8.7" width="6.3" height="6.3" rx="0.8" fill="#ffb900"/>
            </svg>
          </span>
          <span>微软</span>
        </button>
        <button type="button" class="wt-engine-btn" data-engine="google" title="谷歌翻译">
          <span class="wt-engine-ico">
            <svg viewBox="0 0 16 16" width="13" height="13">
              <rect x="6.5" y="4.5" width="8" height="9" rx="1.5" fill="#e2e8f0" stroke="#94a3b8" stroke-width="0.6"/>
              <path d="M1.5 2.5h8.2l-1.5 9H1.5z" fill="#4285f4" rx="1"/>
              <text x="3.1" y="8.8" fill="#ffffff" font-size="5.6" font-weight="700" font-family="sans-serif">G</text>
              <text x="8.3" y="11" fill="#475569" font-size="5" font-weight="600" font-family="sans-serif">文</text>
            </svg>
          </span>
          <span>谷歌</span>
        </button>
        <button type="button" class="wt-engine-btn" data-engine="ai" title="AI 翻译">
          <span class="wt-engine-ico">
            <svg viewBox="0 0 16 16" width="13" height="13" fill="none">
              <path d="M8 1.5l1.6 4.4L14 7.5l-4.4 1.6L8 13.5l-1.6-4.4L2 7.5l4.4-1.6L8 1.5z" fill="#f45b78"/>
            </svg>
          </span>
          <span>AI</span>
        </button>
      </div>
      <div class="wt-menu-actions">
        <button type="button" class="wt-action-btn" data-action="hide">
          <span>在此网站隐藏</span>
          <span>✕</span>
        </button>
        <button type="button" class="wt-action-btn" data-action="settings">
          <span>翻译服务与样式设置</span>
          <span>⚙</span>
        </button>
      </div>
    `;

    // Toast
    const toast = this.doc.createElement('div');
    toast.className = 'wt-toast';
    toast.innerHTML = `
      <span class="wt-toast-text"></span>
      <button type="button" class="wt-toast-ms">切微软翻译</button>
      <button type="button" class="wt-toast-cta">去设置</button>
      <button type="button" class="wt-toast-close" aria-label="关闭">×</button>
    `;

    // Main circular button
    const btn = this.doc.createElement('button');
    btn.type = 'button';
    btn.className = 'wt-ball';
    btn.setAttribute('data-status', 'idle');
    btn.setAttribute('aria-label', '翻译网页');
    btn.innerHTML = `
      <svg class="wt-spinner" viewBox="0 0 46 46" fill="none">
        <circle cx="23" cy="23" r="21" stroke="rgba(255,255,255,0.3)" stroke-width="2.5"/>
        <path d="M23 2 A21 21 0 0 1 44 23" stroke="#ffffff" stroke-width="2.5" stroke-linecap="round"/>
      </svg>
      <svg class="wt-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
        <path d="M4 5h7"/>
        <path d="M7.5 3v2"/>
        <path d="M5 9.5c1.8 2.4 4.2 4 6.5 4.8"/>
        <path d="M10.5 5c-.7 3.6-2.7 6.8-5.5 9"/>
        <path d="M13.5 19l3.5-8.5 3.5 8.5"/>
        <path d="M14.7 16.2h4.6"/>
      </svg>
      <span class="wt-badge"></span>
    `;

    wrap.appendChild(toast);
    wrap.appendChild(menu);
    wrap.appendChild(btn);
    shadow.appendChild(wrap);

    this.host = host;
    this.wrap = wrap;
    this.button = btn;
    this.badge = btn.querySelector('.wt-badge');
    this.statusPill = menu.querySelector('.wt-status-pill');
    this.bilingualBtn = menu.querySelector('[data-mode="bilingual"]');
    this.replaceBtn = menu.querySelector('[data-mode="replace"]');
    this.engineBtns.clear();
    for (const eng of ['microsoft', 'google', 'ai'] as const) {
      const el = menu.querySelector<HTMLButtonElement>(`[data-engine="${eng}"]`);
      if (el) this.engineBtns.set(eng, el);
    }
    this.toastEl = toast;
    this.toastTextEl = toast.querySelector('.wt-toast-text');
    this.toastCtaEl = toast.querySelector('.wt-toast-cta');
    this.toastSwitchMsEl = toast.querySelector('.wt-toast-ms');

    this.bindEvents();
    this.doc.documentElement.appendChild(host);
  }

  private bindEvents(): void {
    if (!this.button || !this.wrap) return;

    // Vertical drag + click handling
    let dragging = false;
    let moved = false;
    let startY = 0;
    let startTopPercent = this.topPercent;

    this.button.addEventListener('pointerdown', (e: PointerEvent) => {
      if (e.button !== 0) return;
      dragging = true;
      moved = false;
      startY = e.clientY;
      startTopPercent = this.topPercent;
      this.button?.setPointerCapture?.(e.pointerId);
    });

    this.button.addEventListener('pointermove', (e: PointerEvent) => {
      if (!dragging) return;
      const dy = e.clientY - startY;
      if (!moved && Math.abs(dy) > 5) {
        moved = true;
        this.button?.classList.add('is-dragging');
        this.wrap?.classList.add('is-dragging');
      }
      if (moved) {
        const vh = this.doc.defaultView?.innerHeight || 800;
        const deltaPct = (dy / vh) * 100;
        this.topPercent = Math.min(92, Math.max(8, startTopPercent + deltaPct));
        this.applyPosition();
      }
    });

    const endDrag = (e: PointerEvent) => {
      if (!dragging) return;
      dragging = false;
      this.button?.classList.remove('is-dragging');
      this.wrap?.classList.remove('is-dragging');
      if (this.button?.hasPointerCapture?.(e.pointerId)) {
        this.button.releasePointerCapture(e.pointerId);
      }
      if (moved) {
        this.callbacks.onPositionCommit(Math.round(this.topPercent * 10) / 10);
      } else {
        this.hideToast();
        this.callbacks.onToggleTranslate();
      }
    };

    this.button.addEventListener('pointerup', endDrag);
    this.button.addEventListener('pointercancel', endDrag);

    this.bilingualBtn?.addEventListener('click', () => {
      this.callbacks.onSelectMode('bilingual');
    });

    this.replaceBtn?.addEventListener('click', () => {
      this.callbacks.onSelectMode('replace');
    });

    for (const [eng, btn] of this.engineBtns.entries()) {
      btn.addEventListener('click', () => {
        this.hideToast();
        this.callbacks.onSelectEngine(eng);
      });
    }

    this.wrap.querySelector('[data-action="hide"]')?.addEventListener('click', () => {
      this.callbacks.onHideOnSite();
    });

    this.wrap.querySelector('[data-action="settings"]')?.addEventListener('click', () => {
      this.callbacks.onOpenSettings();
    });

    this.toastSwitchMsEl?.addEventListener('click', () => {
      this.hideToast();
      this.callbacks.onSwitchToMicrosoft();
    });

    this.toastCtaEl?.addEventListener('click', () => {
      this.hideToast();
      this.callbacks.onOpenSettings();
    });

    this.toastEl?.querySelector('.wt-toast-close')?.addEventListener('click', () => {
      this.hideToast();
    });
  }
}
