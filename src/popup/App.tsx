import React, { useEffect, useState } from 'react';
import { ENGINE_META, TARGET_LANGUAGES } from '../shared/constants';
import { EngineBadgeIcon } from '../shared/EngineIcons';
import {
  getActiveProfile,
  getSettings,
  updateSettings,
  updateSiteRule,
} from '../shared/storage';
import type {
  ExtensionSettings,
  PageStateSnapshot,
  RuntimeMessage,
  TargetLang,
  TranslationEngine,
  TranslationMode,
} from '../shared/types';
import { extractHostname, isLocalhostUrl } from '../shared/url';

export const App: React.FC = () => {
  const [settings, setSettings] = useState<ExtensionSettings | null>(null);
  const [tabId, setTabId] = useState<number | null>(null);
  const [hostname, setHostname] = useState<string>('');
  const [isWebPage, setIsWebPage] = useState<boolean>(true);
  const [pageState, setPageState] = useState<PageStateSnapshot | null>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | null = null;

    const init = async () => {
      const loaded = await getSettings();
      setSettings(loaded);

      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id || !tab.url) {
        setIsWebPage(false);
        return;
      }

      const host = extractHostname(tab.url);
      if (!host) {
        setIsWebPage(false);
        return;
      }

      setTabId(tab.id);
      setHostname(host);
      setIsWebPage(true);

      const fetchState = async () => {
        try {
          const snapshot = (await chrome.tabs.sendMessage(tab.id!, {
            type: 'GET_PAGE_STATE',
          } satisfies RuntimeMessage)) as PageStateSnapshot | undefined;
          if (snapshot) {
            setPageState(snapshot);
          }
        } catch {
          // Content script might not be injected yet (e.g., tab opened before extension installed)
          setPageState(null);
        }
      };

      await fetchState();
      timer = setInterval(() => {
        void fetchState();
      }, 600);
    };

    void init();
    return () => {
      if (timer) clearInterval(timer);
    };
  }, []);

  if (!settings) {
    return <div className="popup-container">加载中...</div>;
  }

  const activeProfile = getActiveProfile(settings);
  const activeEngine: TranslationEngine = pageState?.engine ?? settings.engine;
  const needsKey =
    activeEngine === 'ai' &&
    !activeProfile.apiKey.trim() &&
    !isLocalhostUrl(activeProfile.baseUrl);
  const currentMode: TranslationMode = pageState?.mode ?? settings.defaultMode;
  const siteRule = hostname ? settings.siteRules[hostname] ?? {} : {};
  const siteRuleMode = siteRule.neverTranslate
    ? 'never'
    : siteRule.autoTranslate
      ? 'auto'
      : 'manual';

  const openOptions = () => {
    void chrome.runtime.openOptionsPage();
  };

  const handleToggleTranslate = async () => {
    if (tabId === null) return;
    try {
      const nextState = (await chrome.tabs.sendMessage(tabId, {
        type: 'TOGGLE_TRANSLATE',
      } satisfies RuntimeMessage)) as PageStateSnapshot | undefined;
      if (nextState) setPageState(nextState);
    } catch {
      // Ignore if tab cannot receive message
    }
  };

  const handleEngineChange = async (engine: TranslationEngine) => {
    const next = await updateSettings((s) => ({ ...s, engine }));
    setSettings(next);
    if (tabId !== null) {
      try {
        const nextState = (await chrome.tabs.sendMessage(tabId, {
          type: 'SET_ENGINE',
          engine,
        } satisfies RuntimeMessage)) as PageStateSnapshot | undefined;
        if (nextState) setPageState(nextState);
      } catch {
        // Ignore
      }
    }
  };

  const handleModeChange = async (mode: TranslationMode) => {
    const next = await updateSettings((s) => ({ ...s, defaultMode: mode }));
    setSettings(next);
    if (tabId !== null) {
      try {
        const nextState = (await chrome.tabs.sendMessage(tabId, {
          type: 'SET_MODE',
          mode,
        } satisfies RuntimeMessage)) as PageStateSnapshot | undefined;
        if (nextState) setPageState(nextState);
      } catch {
        // Ignore
      }
    }
  };

  const handleTargetLangChange = async (targetLang: TargetLang) => {
    const next = await updateSettings((s) => ({ ...s, targetLang }));
    setSettings(next);
    if (tabId !== null) {
      try {
        const nextState = (await chrome.tabs.sendMessage(tabId, {
          type: 'SET_TARGET_LANG',
          targetLang,
        } satisfies RuntimeMessage)) as PageStateSnapshot | undefined;
        if (nextState) setPageState(nextState);
      } catch {
        // Ignore
      }
    }
  };

  const handleProfileChange = async (profileId: string) => {
    const next = await updateSettings((s) => ({ ...s, activeProfileId: profileId }));
    setSettings(next);
  };

  const handleSiteRuleMode = async (mode: 'manual' | 'auto' | 'never') => {
    if (!hostname) return;
    const next = await updateSiteRule(hostname, {
      autoTranslate: mode === 'auto',
      neverTranslate: mode === 'never',
    });
    setSettings(next);
  };

  const handleToggleBall = async (show: boolean) => {
    if (!hostname) return;
    const next = await updateSiteRule(hostname, { hideFloatingBall: !show });
    setSettings(next);
  };

  const isTranslating = pageState?.status === 'translating';
  const isTranslated = pageState?.status === 'translated';

  let ctaLabel = '翻译当前网页';
  if (!isWebPage) {
    ctaLabel = '当前页面不支持翻译';
  } else if (isTranslating) {
    const progress =
      pageState.totalCount > 0
        ? ` (${pageState.translatedCount}/${pageState.totalCount})`
        : '';
    ctaLabel = `翻译中${progress} · 点击还原`;
  } else if (isTranslated) {
    ctaLabel = '已翻译 · 点击还原原文';
  }

  return (
    <div className="popup-container">
      <header className="popup-header">
        <div className="brand">
          <div className="brand-badge">译</div>
          <div>
            <div className="brand-title">智译网页</div>
            <div className="brand-sub">微软 / 谷歌 / AI 双语网页翻译</div>
          </div>
        </div>
        <button
          type="button"
          className="icon-btn"
          title="打开完整设置"
          onClick={openOptions}
        >
          ⚙
        </button>
      </header>

      {needsKey && (
        <div className="warning-banner" onClick={openOptions} role="button" tabIndex={0}>
          <span>尚未配置 AI API Key</span>
          <span className="warning-link">去配置 →</span>
        </div>
      )}

      <button
        type="button"
        className={`primary-cta ${isTranslated || isTranslating ? 'is-translated' : ''}`}
        disabled={!isWebPage}
        onClick={handleToggleTranslate}
      >
        {ctaLabel}
      </button>

      {pageState?.status === 'error' && pageState.errorMessage && (
        <div className="error-text">
          <span>{pageState.errorMessage}</span>
          {activeEngine !== 'microsoft' && (
            <button
              type="button"
              className="error-switch-btn"
              onClick={() => handleEngineChange('microsoft')}
            >
              切换至微软翻译并重试
            </button>
          )}
        </div>
      )}

      <section className="card">
        <div>
          <div className="field-label" style={{ marginBottom: 6 }}>
            翻译引擎
          </div>
          <div className="engine-grid">
            {ENGINE_META.map((eng) => (
              <button
                key={eng.id}
                type="button"
                className={`engine-btn ${activeEngine === eng.id ? 'is-active' : ''}`}
                title={eng.description}
                onClick={() => handleEngineChange(eng.id)}
              >
                <EngineBadgeIcon engine={eng.id} size={24} />
                <span>{eng.name}</span>
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="card">
        <div>
          <div className="field-label" style={{ marginBottom: 6 }}>
            译文显示模式
          </div>
          <div className="segmented">
            <button
              type="button"
              className={`seg-btn ${currentMode === 'bilingual' ? 'is-active' : ''}`}
              onClick={() => handleModeChange('bilingual')}
            >
              双语对照
            </button>
            <button
              type="button"
              className={`seg-btn ${currentMode === 'replace' ? 'is-active' : ''}`}
              onClick={() => handleModeChange('replace')}
            >
              直接替换
            </button>
          </div>
        </div>

        <div className="field-row">
          <span className="field-label">目标语言</span>
          <select
            className="select-input"
            value={settings.targetLang}
            onChange={(e) => handleTargetLangChange(e.target.value as TargetLang)}
          >
            {TARGET_LANGUAGES.map((lang) => (
              <option key={lang.code} value={lang.code}>
                {lang.label}
              </option>
            ))}
          </select>
        </div>

        {activeEngine === 'ai' && (
          <div className="field-row">
            <span className="field-label">AI 接口方案</span>
            <select
              className="select-input"
              value={activeProfile.id}
              onChange={(e) => handleProfileChange(e.target.value)}
            >
              {settings.profiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.model || '未填模型'})
                </option>
              ))}
            </select>
          </div>
        )}
      </section>

      {isWebPage && hostname && (
        <section className="card">
          <div className="field-row">
            <span className="field-label">当前站点</span>
            <span className="site-domain" title={hostname}>
              {hostname}
            </span>
          </div>

          <div className="segmented segmented-3">
            <button
              type="button"
              className={`seg-btn ${siteRuleMode === 'manual' ? 'is-active' : ''}`}
              onClick={() => handleSiteRuleMode('manual')}
            >
              手动
            </button>
            <button
              type="button"
              className={`seg-btn ${siteRuleMode === 'auto' ? 'is-active' : ''}`}
              onClick={() => handleSiteRuleMode('auto')}
            >
              自动翻译
            </button>
            <button
              type="button"
              className={`seg-btn ${siteRuleMode === 'never' ? 'is-active' : ''}`}
              onClick={() => handleSiteRuleMode('never')}
            >
              永不翻译
            </button>
          </div>

          <div className="field-row">
            <span className="field-label">显示右侧悬浮球</span>
            <label className="switch">
              <input
                type="checkbox"
                checked={settings.floatingBall.enabled && !siteRule.hideFloatingBall}
                onChange={(e) => handleToggleBall(e.target.checked)}
              />
              <span className="slider" />
            </label>
          </div>
        </section>
      )}
    </div>
  );
};
