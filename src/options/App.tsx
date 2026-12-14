import React, { useEffect, useState } from 'react';
import {
  BILINGUAL_STYLE_OPTIONS,
  DEFAULT_SYSTEM_PROMPT,
  ENGINE_META,
  PROVIDER_PRESETS,
  TARGET_LANGUAGES,
} from '../shared/constants';
import { EngineBadgeIcon } from '../shared/EngineIcons';
import { getSettings, saveSettings } from '../shared/storage';
import type {
  ApiProfile,
  BilingualStyle,
  CacheStatsResponse,
  ExtensionSettings,
  RuntimeMessage,
  TargetLang,
  TestConnectionResponse,
  TranslationEngine,
  TranslationMode,
} from '../shared/types';
import { normalizeChatCompletionsUrl } from '../shared/url';

type TabKey = 'api' | 'display' | 'rules';

export const App: React.FC = () => {
  const [settings, setSettings] = useState<ExtensionSettings | null>(null);
  const [selectedProfileId, setSelectedProfileId] = useState<string>('');
  const [activeTab, setActiveTab] = useState<TabKey>('api');
  const [showKey, setShowKey] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);

  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<TestConnectionResponse | null>(null);
  const [msTesting, setMsTesting] = useState(false);
  const [msTestResult, setMsTestResult] = useState<TestConnectionResponse | null>(null);
  const [showMsAdvanced, setShowMsAdvanced] = useState(false);
  const [showMsKey, setShowMsKey] = useState(false);
  const [googleTesting, setGoogleTesting] = useState(false);
  const [googleTestResult, setGoogleTestResult] = useState<TestConnectionResponse | null>(null);
  const [showGoogleAdvanced, setShowGoogleAdvanced] = useState(false);
  const [showGoogleKey, setShowGoogleKey] = useState(false);
  const [saveNotice, setSaveNotice] = useState<string>('');

  const [cacheCount, setCacheCount] = useState<number>(0);
  const [newDomain, setNewDomain] = useState<string>('');

  const loadCacheCount = async () => {
    try {
      const res = (await chrome.runtime.sendMessage({
        type: 'GET_CACHE_STATS',
      } satisfies RuntimeMessage)) as CacheStatsResponse | undefined;
      if (res?.ok) {
        setCacheCount(res.count);
      }
    } catch {
      // Ignore
    }
  };

  useEffect(() => {
    void getSettings().then((loaded) => {
      setSettings(loaded);
      setSelectedProfileId(loaded.activeProfileId);
    });
    void loadCacheCount();
  }, []);

  if (!settings) {
    return <div className="options-shell">正在加载设置...</div>;
  }

  const editingProfile =
    settings.profiles.find((p) => p.id === selectedProfileId) ?? settings.profiles[0];

  const updateEditingProfile = (patch: Partial<ApiProfile>) => {
    setSettings((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        profiles: prev.profiles.map((p) =>
          p.id === editingProfile.id ? { ...p, ...patch } : p
        ),
      };
    });
    setTestResult(null);
  };

  const persistSettings = async (next: ExtensionSettings, msg = '设置已保存并立即生效') => {
    const saved = await saveSettings(next);
    setSettings(saved);
    setSaveNotice(msg);
    setTimeout(() => setSaveNotice(''), 2800);
  };

  const handleAddProfile = () => {
    const id = `profile-${Date.now()}`;
    const newProfile: ApiProfile = {
      id,
      name: '新 AI 配置',
      baseUrl: 'https://api.deepseek.com/v1',
      apiKey: '',
      model: 'deepseek-chat',
    };
    const next: ExtensionSettings = {
      ...settings,
      profiles: [...settings.profiles, newProfile],
      activeProfileId: id,
    };
    setSettings(next);
    setSelectedProfileId(id);
    setTestResult(null);
  };

  const handleDeleteProfile = async () => {
    if (settings.profiles.length <= 1) return;
    const remaining = settings.profiles.filter((p) => p.id !== editingProfile.id);
    const nextActiveId =
      settings.activeProfileId === editingProfile.id ? remaining[0].id : settings.activeProfileId;
    const next: ExtensionSettings = {
      ...settings,
      profiles: remaining,
      activeProfileId: nextActiveId,
    };
    setSelectedProfileId(nextActiveId);
    await persistSettings(next, '已删除配置方案');
  };

  const handleApplyPreset = (presetId: string) => {
    const preset = PROVIDER_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    updateEditingProfile({
      name: preset.name,
      baseUrl: preset.baseUrl,
      model: preset.defaultModel,
    });
  };

  const handleTestConnection = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = (await chrome.runtime.sendMessage({
        type: 'TEST_CONNECTION',
        baseUrl: editingProfile.baseUrl,
        apiKey: editingProfile.apiKey,
        model: editingProfile.model,
      } satisfies RuntimeMessage)) as TestConnectionResponse;
      setTestResult(res);
    } catch (err) {
      setTestResult({
        ok: false,
        error: err instanceof Error ? err.message : '无法连接到后台服务',
      });
    } finally {
      setTesting(false);
    }
  };

  const handleSaveApiTab = async () => {
    const next: ExtensionSettings = {
      ...settings,
      activeProfileId: editingProfile.id,
    };
    await persistSettings(next, 'AI 配置已保存并设为当前启用方案');
  };

  const handleTestEngine = async (engine: 'microsoft' | 'google') => {
    if (engine === 'microsoft') {
      setMsTesting(true);
      setMsTestResult(null);
      try {
        const res = (await chrome.runtime.sendMessage({
          type: 'TEST_ENGINE_CONNECTION',
          engine: 'microsoft',
          microsoftConfig: settings.microsoftConfig,
        } satisfies RuntimeMessage)) as TestConnectionResponse;
        setMsTestResult(res);
      } catch (err) {
        setMsTestResult({
          ok: false,
          error: err instanceof Error ? err.message : '无法连接到后台服务',
        });
      } finally {
        setMsTesting(false);
      }
      return;
    }

    setGoogleTesting(true);
    setGoogleTestResult(null);
    try {
      const res = (await chrome.runtime.sendMessage({
        type: 'TEST_ENGINE_CONNECTION',
        engine: 'google',
        googleConfig: settings.googleConfig,
      } satisfies RuntimeMessage)) as TestConnectionResponse;
      setGoogleTestResult(res);
    } catch (err) {
      setGoogleTestResult({
        ok: false,
        error: err instanceof Error ? err.message : '无法连接到后台服务',
      });
    } finally {
      setGoogleTesting(false);
    }
  };

  const handleSelectEngine = async (engine: TranslationEngine) => {
    await persistSettings(
      { ...settings, engine },
      `默认翻译引擎已切换为：${ENGINE_META.find((e) => e.id === engine)?.name ?? engine}`
    );
  };

  const handleClearCache = async () => {
    await chrome.runtime.sendMessage({ type: 'CLEAR_CACHE' } satisfies RuntimeMessage);
    setCacheCount(0);
    setSaveNotice('本地译文缓存已清空');
    setTimeout(() => setSaveNotice(''), 2500);
  };

  const handleAddSiteRule = async () => {
    const clean = newDomain.trim().replace(/^https?:\/\//, '').split('/')[0].toLowerCase();
    if (!clean) return;
    const next: ExtensionSettings = {
      ...settings,
      siteRules: {
        ...settings.siteRules,
        [clean]: settings.siteRules[clean] ?? { autoTranslate: true },
      },
    };
    setNewDomain('');
    await persistSettings(next, `已添加站点规则: ${clean}`);
  };

  let endpointPreview = '';
  try {
    if (editingProfile.baseUrl.trim()) {
      endpointPreview = normalizeChatCompletionsUrl(editingProfile.baseUrl);
    }
  } catch {
    endpointPreview = '请输入合法的 http:// 或 https:// 地址';
  }

  return (
    <div className="options-shell">
      <aside className="sidebar">
        <div className="sidebar-brand">
          <div className="brand-logo">译</div>
          <div>
            <div className="brand-name">智译网页</div>
            <div className="brand-desc">AI Web Translator</div>
          </div>
        </div>

        <nav className="nav-list">
          <button
            type="button"
            className={`nav-item ${activeTab === 'api' ? 'is-active' : ''}`}
            onClick={() => setActiveTab('api')}
          >
            翻译服务配置
          </button>
          <button
            type="button"
            className={`nav-item ${activeTab === 'display' ? 'is-active' : ''}`}
            onClick={() => setActiveTab('display')}
          >
            显示与翻译设置
          </button>
          <button
            type="button"
            className={`nav-item ${activeTab === 'rules' ? 'is-active' : ''}`}
            onClick={() => setActiveTab('rules')}
          >
            站点规则与缓存
          </button>
        </nav>

        {saveNotice && <div className="status-banner is-ok">{saveNotice}</div>}
      </aside>

      <main className="main-panel">
        {activeTab === 'api' && (
          <>
            <section className="panel-card">
              <div>
                <h1 className="panel-title">默认翻译引擎</h1>
                <p className="panel-subtitle">
                  选择默认使用的翻译服务。微软翻译与谷歌翻译均免 Key 开箱即用；AI 翻译支持接入 DeepSeek 等大模型。
                </p>
              </div>

              <div className="engine-cards">
                {ENGINE_META.map((eng) => (
                  <button
                    key={eng.id}
                    type="button"
                    className={`engine-card ${settings.engine === eng.id ? 'is-active' : ''}`}
                    onClick={() => handleSelectEngine(eng.id)}
                  >
                    <EngineBadgeIcon engine={eng.id} size={28} />
                    <div>
                      <div className="engine-card-title">
                        <span>{eng.name}</span>
                        {eng.id === 'microsoft' && <span className="engine-card-badge">默认</span>}
                      </div>
                      <div className="engine-card-desc">{eng.description}</div>
                    </div>
                  </button>
                ))}
              </div>
            </section>

            {settings.engine === 'microsoft' && (
              <section className="panel-card">
                <div>
                  <h2 className="panel-title">微软翻译服务配置</h2>
                  <p className="panel-subtitle">
                    默认使用 Edge 免费翻译服务（保留段内链接与加粗格式，无需配置 API Key）。
                  </p>
                </div>

                <span className="info-pill">✓ 免 Key 开箱即用 · 国内直连稳定</span>

                {msTestResult && (
                  <div className={`status-banner ${msTestResult.ok ? 'is-ok' : 'is-err'}`}>
                    {msTestResult.ok
                      ? `连接成功（耗时 ${msTestResult.latencyMs}ms）· 示例译文：${msTestResult.sample}`
                      : `连接失败：${msTestResult.error}`}
                  </div>
                )}

                <div className="action-row">
                  <div className="action-left">
                    <button
                      type="button"
                      className="btn-secondary"
                      disabled={msTesting}
                      onClick={() => handleTestEngine('microsoft')}
                    >
                      {msTesting ? '测试中...' : '测试连接'}
                    </button>
                    <button
                      type="button"
                      className="btn-primary"
                      onClick={() => persistSettings(settings, '微软翻译配置已保存')}
                    >
                      保存配置
                    </button>
                  </div>
                </div>

                <button
                  type="button"
                  className="advanced-toggle"
                  onClick={() => setShowMsAdvanced((v) => !v)}
                >
                  <span>{showMsAdvanced ? '▼' : '▶'}</span>
                  <span>可选高级配置（自定义端点 / Azure 官方 Key）</span>
                </button>

                {showMsAdvanced && (
                  <div className="form-grid">
                    <div className="form-field">
                      <label className="form-label">自定义端点 URL（留空走默认）</label>
                      <input
                        className="text-input"
                        value={settings.microsoftConfig.customEndpoint}
                        onChange={(e) =>
                          setSettings({
                            ...settings,
                            microsoftConfig: {
                              ...settings.microsoftConfig,
                              customEndpoint: e.target.value,
                            },
                          })
                        }
                        placeholder="https://edge.microsoft.com/translate/translatetext"
                      />
                    </div>
                    <div className="form-field">
                      <label className="form-label">Azure Translator Subscription Key（可选）</label>
                      <div className="input-with-btn">
                        <input
                          type={showMsKey ? 'text' : 'password'}
                          className="text-input"
                          value={settings.microsoftConfig.apiKey}
                          onChange={(e) =>
                            setSettings({
                              ...settings,
                              microsoftConfig: {
                                ...settings.microsoftConfig,
                                apiKey: e.target.value,
                              },
                            })
                          }
                          placeholder="留空则使用免费 Edge 接口"
                        />
                        <button
                          type="button"
                          className="btn-secondary"
                          onClick={() => setShowMsKey((v) => !v)}
                        >
                          {showMsKey ? '隐藏' : '显示'}
                        </button>
                      </div>
                    </div>
                    <div className="form-field">
                      <label className="form-label">Azure Region（如 eastasia，可选）</label>
                      <input
                        className="text-input"
                        value={settings.microsoftConfig.region}
                        onChange={(e) =>
                          setSettings({
                            ...settings,
                            microsoftConfig: {
                              ...settings.microsoftConfig,
                              region: e.target.value,
                            },
                          })
                        }
                        placeholder="global 或资源所在区域"
                      />
                    </div>
                  </div>
                )}
              </section>
            )}

            {settings.engine === 'google' && (
              <section className="panel-card">
                <div>
                  <h2 className="panel-title">谷歌翻译服务配置</h2>
                  <p className="panel-subtitle">
                    默认使用谷歌翻译公开接口（无需 API Key）；如无海外代理，可填写自定义镜像/反代地址或切回微软翻译。
                  </p>
                </div>

                <span className="info-pill">✓ 免 Key 公开接口 · 支持自定义反代</span>

                {googleTestResult && (
                  <div className={`status-banner ${googleTestResult.ok ? 'is-ok' : 'is-err'}`}>
                    {googleTestResult.ok
                      ? `连接成功（耗时 ${googleTestResult.latencyMs}ms）· 示例译文：${googleTestResult.sample}`
                      : `连接失败：${googleTestResult.error}`}
                  </div>
                )}

                <div className="action-row">
                  <div className="action-left">
                    <button
                      type="button"
                      className="btn-secondary"
                      disabled={googleTesting}
                      onClick={() => handleTestEngine('google')}
                    >
                      {googleTesting ? '测试中...' : '测试连接'}
                    </button>
                    <button
                      type="button"
                      className="btn-primary"
                      onClick={() => persistSettings(settings, '谷歌翻译配置已保存')}
                    >
                      保存配置
                    </button>
                  </div>
                </div>

                <button
                  type="button"
                  className="advanced-toggle"
                  onClick={() => setShowGoogleAdvanced((v) => !v)}
                >
                  <span>{showGoogleAdvanced ? '▼' : '▶'}</span>
                  <span>可选高级配置（自定义镜像/代理地址 / Cloud API Key）</span>
                </button>

                {showGoogleAdvanced && (
                  <div className="form-grid">
                    <div className="form-field">
                      <label className="form-label">自定义镜像 / 代理地址（留空走官方）</label>
                      <input
                        className="text-input"
                        value={settings.googleConfig.customEndpoint}
                        onChange={(e) =>
                          setSettings({
                            ...settings,
                            googleConfig: {
                              ...settings.googleConfig,
                              customEndpoint: e.target.value,
                            },
                          })
                        }
                        placeholder="https://translate.googleapis.com"
                      />
                    </div>
                    <div className="form-field">
                      <label className="form-label">Google Cloud Translation API Key（可选）</label>
                      <div className="input-with-btn">
                        <input
                          type={showGoogleKey ? 'text' : 'password'}
                          className="text-input"
                          value={settings.googleConfig.apiKey}
                          onChange={(e) =>
                            setSettings({
                              ...settings,
                              googleConfig: {
                                ...settings.googleConfig,
                                apiKey: e.target.value,
                              },
                            })
                          }
                          placeholder="留空则使用免费公开接口"
                        />
                        <button
                          type="button"
                          className="btn-secondary"
                          onClick={() => setShowGoogleKey((v) => !v)}
                        >
                          {showGoogleKey ? '隐藏' : '显示'}
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </section>
            )}

            {settings.engine === 'ai' && (
              <>
                <section className="panel-card">
                  <div>
                    <h2 className="panel-title">AI 接口配置</h2>
                    <p className="panel-subtitle">
                      支持 DeepSeek 及任意 OpenAI Chat Completions 兼容接口，支持保存多套方案随时切换。
                    </p>
                  </div>

              <div className="profile-bar">
                {settings.profiles.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className={`profile-chip ${p.id === editingProfile.id ? 'is-active' : ''}`}
                    onClick={() => {
                      setSelectedProfileId(p.id);
                      setTestResult(null);
                    }}
                  >
                    {p.id === settings.activeProfileId && <span className="profile-dot" />}
                    <span>{p.name}</span>
                  </button>
                ))}
                <button type="button" className="preset-btn" onClick={handleAddProfile}>
                  + 新增方案
                </button>
              </div>

              <div className="form-field">
                <span className="form-label">快速填充常用服务商预设</span>
                <div className="preset-grid">
                  {PROVIDER_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      className="preset-btn"
                      title={preset.hint}
                      onClick={() => handleApplyPreset(preset.id)}
                    >
                      {preset.name}
                    </button>
                  ))}
                </div>
              </div>

              <div className="form-grid">
                <div className="form-field">
                  <label className="form-label" htmlFor="profile-name">
                    方案名称
                  </label>
                  <input
                    id="profile-name"
                    className="text-input"
                    value={editingProfile.name}
                    onChange={(e) => updateEditingProfile({ name: e.target.value })}
                    placeholder="例如：DeepSeek 官方"
                  />
                </div>

                <div className="form-field">
                  <label className="form-label" htmlFor="profile-base-url">
                    Base URL
                  </label>
                  <input
                    id="profile-base-url"
                    className="text-input"
                    value={editingProfile.baseUrl}
                    onChange={(e) => updateEditingProfile({ baseUrl: e.target.value })}
                    placeholder="https://api.deepseek.com/v1"
                  />
                  {endpointPreview && (
                    <span className="form-hint">实际请求地址：{endpointPreview}</span>
                  )}
                </div>

                <div className="form-field">
                  <label className="form-label" htmlFor="profile-api-key">
                    API Key
                  </label>
                  <div className="input-with-btn">
                    <input
                      id="profile-api-key"
                      type={showKey ? 'text' : 'password'}
                      className="text-input"
                      value={editingProfile.apiKey}
                      onChange={(e) => updateEditingProfile({ apiKey: e.target.value })}
                      placeholder="sk-..."
                    />
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={() => setShowKey((v) => !v)}
                    >
                      {showKey ? '隐藏' : '显示'}
                    </button>
                  </div>
                </div>

                <div className="form-field">
                  <label className="form-label" htmlFor="profile-model">
                    Model 模型名称
                  </label>
                  <input
                    id="profile-model"
                    className="text-input"
                    value={editingProfile.model}
                    onChange={(e) => updateEditingProfile({ model: e.target.value })}
                    placeholder="deepseek-chat"
                  />
                </div>
              </div>

              {testResult && (
                <div className={`status-banner ${testResult.ok ? 'is-ok' : 'is-err'}`}>
                  {testResult.ok
                    ? `连接成功（耗时 ${testResult.latencyMs}ms）· 示例译文：${testResult.sample}`
                    : `连接失败：${testResult.error}`}
                </div>
              )}

              <div className="action-row">
                <div className="action-left">
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={testing}
                    onClick={handleTestConnection}
                  >
                    {testing ? '测试中...' : '测试连接'}
                  </button>
                  <button type="button" className="btn-primary" onClick={handleSaveApiTab}>
                    保存并启用此方案
                  </button>
                </div>
                {settings.profiles.length > 1 && (
                  <button type="button" className="btn-danger" onClick={handleDeleteProfile}>
                    删除此方案
                  </button>
                )}
              </div>
            </section>

            <section className="panel-card">
              <button
                type="button"
                className="advanced-toggle"
                onClick={() => setShowAdvanced((v) => !v)}
              >
                <span>{showAdvanced ? '▼' : '▶'}</span>
                <span>高级参数（Prompt、并发数、单批段数）</span>
              </button>

              {showAdvanced && (
                <div className="form-grid">
                  <div className="form-field">
                    <div className="form-label">
                      <span>自定义翻译系统提示词 (System Prompt)</span>
                      <button
                        type="button"
                        className="preset-btn"
                        onClick={() =>
                          setSettings({
                            ...settings,
                            advanced: { ...settings.advanced, customPrompt: DEFAULT_SYSTEM_PROMPT },
                          })
                        }
                      >
                        恢复默认
                      </button>
                    </div>
                    <textarea
                      rows={5}
                      className="textarea-input"
                      value={settings.advanced.customPrompt}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          advanced: { ...settings.advanced, customPrompt: e.target.value },
                        })
                      }
                    />
                  </div>

                  <div className="two-col">
                    <div className="form-field">
                      <label className="form-label">并发请求数 (1-8)</label>
                      <input
                        type="number"
                        min={1}
                        max={8}
                        className="text-input"
                        value={settings.advanced.concurrency}
                        onChange={(e) =>
                          setSettings({
                            ...settings,
                            advanced: {
                              ...settings.advanced,
                              concurrency: Number(e.target.value) || 3,
                            },
                          })
                        }
                      />
                    </div>
                    <div className="form-field">
                      <label className="form-label">单批最大段数 (1-25)</label>
                      <input
                        type="number"
                        min={1}
                        max={25}
                        className="text-input"
                        value={settings.advanced.batchSize}
                        onChange={(e) =>
                          setSettings({
                            ...settings,
                            advanced: {
                              ...settings.advanced,
                              batchSize: Number(e.target.value) || 12,
                            },
                          })
                        }
                      />
                    </div>
                    <div className="form-field">
                      <label className="form-label">Temperature (0-1)</label>
                      <input
                        type="number"
                        min={0}
                        max={1}
                        step={0.1}
                        className="text-input"
                        value={settings.advanced.temperature}
                        onChange={(e) =>
                          setSettings({
                            ...settings,
                            advanced: {
                              ...settings.advanced,
                              temperature: Number(e.target.value),
                            },
                          })
                        }
                      />
                    </div>
                  </div>

                  <div>
                    <button
                      type="button"
                      className="btn-primary"
                      onClick={() => persistSettings(settings, '高级参数已保存')}
                    >
                      保存高级参数
                    </button>
                  </div>
                </div>
              )}
            </section>
              </>
            )}
          </>
        )}

        {activeTab === 'display' && (
          <section className="panel-card">
            <div>
              <h1 className="panel-title">显示与翻译设置</h1>
              <p className="panel-subtitle">配置默认翻译模式、目标语言及双语对照的排版样式。</p>
            </div>

            <div className="form-grid">
              <div className="form-field">
                <label className="form-label">默认翻译模式</label>
                <select
                  className="select-full"
                  value={settings.defaultMode}
                  onChange={(e) =>
                    persistSettings({
                      ...settings,
                      defaultMode: e.target.value as TranslationMode,
                    })
                  }
                >
                  <option value="bilingual">双语对照（在原文旁或下方新增译文）</option>
                  <option value="replace">直接替换（用译文直接替换网页原文）</option>
                </select>
              </div>

              <div className="form-field">
                <label className="form-label">默认目标语言</label>
                <select
                  className="select-full"
                  value={settings.targetLang}
                  onChange={(e) =>
                    persistSettings({
                      ...settings,
                      targetLang: e.target.value as TargetLang,
                    })
                  }
                >
                  {TARGET_LANGUAGES.map((lang) => (
                    <option key={lang.code} value={lang.code}>
                      {lang.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="form-field">
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={settings.floatingBall.enabled}
                    onChange={(e) =>
                      persistSettings({
                        ...settings,
                        floatingBall: { ...settings.floatingBall, enabled: e.target.checked },
                      })
                    }
                  />
                  <span>全局在网页右侧显示圆形翻译悬浮球（快捷键 Alt+T 始终可用）</span>
                </label>
              </div>

              <div className="form-field">
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={settings.translateHeaderNav}
                    onChange={(e) =>
                      persistSettings({
                        ...settings,
                        translateHeaderNav: e.target.checked,
                      })
                    }
                  />
                  <span>双语对照模式下也翻译顶部导航栏（&lt;header&gt; / &lt;nav&gt;）</span>
                </label>
                <span className="form-hint">
                  默认关闭以防止双语撑宽导航栏挤压搜索框；「直接替换」模式下始终正常翻译导航栏。
                </span>
              </div>

              <div className="form-field">
                <label className="form-label">双语模式译文样式</label>
                <div className="style-grid">
                  {BILINGUAL_STYLE_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      className={`style-card ${settings.bilingualStyle === opt.value ? 'is-active' : ''}`}
                      onClick={() =>
                        persistSettings({
                          ...settings,
                          bilingualStyle: opt.value as BilingualStyle,
                        })
                      }
                    >
                      <div className="style-card-title">{opt.label}</div>
                      <div className="style-card-desc">{opt.description}</div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="preview-box">
                <div style={{ fontSize: 12, color: '#64748b', marginBottom: 8 }}>双语效果预览</div>
                <div style={{ fontWeight: 700, fontSize: 16 }}>
                  Software Engineer{' '}
                  <span style={{ marginLeft: 6 }}>软件工程师</span>
                </div>
                <p style={{ marginTop: 8, color: '#1e293b' }}>
                  You&apos;ll run agentic coding sessions on real engineering tasks.
                  <span className={`preview-trans-block style-${settings.bilingualStyle}`}>
                    你将针对真实的工程任务运行智能体编码会话。
                  </span>
                </p>
              </div>
            </div>
          </section>
        )}

        {activeTab === 'rules' && (
          <>
            <section className="panel-card">
              <div>
                <h1 className="panel-title">站点规则管理</h1>
                <p className="panel-subtitle">为特定域名设置自动翻译、永不翻译或隐藏右侧悬浮球。</p>
              </div>

              <div className="input-with-btn">
                <input
                  className="text-input"
                  value={newDomain}
                  onChange={(e) => setNewDomain(e.target.value)}
                  placeholder="输入域名，例如 github.com"
                />
                <button type="button" className="btn-primary" onClick={handleAddSiteRule}>
                  添加域名
                </button>
              </div>

              <div className="rules-table">
                {Object.keys(settings.siteRules).length === 0 && (
                  <div className="form-hint">暂无自定义站点规则，可在网页弹窗中快速添加。</div>
                )}

                {Object.entries(settings.siteRules).map(([domain, rule]) => (
                  <div key={domain} className="rule-row">
                    <span className="rule-domain">{domain}</span>
                    <div className="rule-controls">
                      <label className="checkbox-label">
                        <input
                          type="checkbox"
                          checked={Boolean(rule.autoTranslate)}
                          onChange={(e) =>
                            persistSettings({
                              ...settings,
                              siteRules: {
                                ...settings.siteRules,
                                [domain]: {
                                  ...rule,
                                  autoTranslate: e.target.checked,
                                  neverTranslate: e.target.checked ? false : rule.neverTranslate,
                                },
                              },
                            })
                          }
                        />
                        <span>自动翻译</span>
                      </label>

                      <label className="checkbox-label">
                        <input
                          type="checkbox"
                          checked={Boolean(rule.neverTranslate)}
                          onChange={(e) =>
                            persistSettings({
                              ...settings,
                              siteRules: {
                                ...settings.siteRules,
                                [domain]: {
                                  ...rule,
                                  neverTranslate: e.target.checked,
                                  autoTranslate: e.target.checked ? false : rule.autoTranslate,
                                },
                              },
                            })
                          }
                        />
                        <span>永不翻译</span>
                      </label>

                      <label className="checkbox-label">
                        <input
                          type="checkbox"
                          checked={Boolean(rule.hideFloatingBall)}
                          onChange={(e) =>
                            persistSettings({
                              ...settings,
                              siteRules: {
                                ...settings.siteRules,
                                [domain]: {
                                  ...rule,
                                  hideFloatingBall: e.target.checked,
                                },
                              },
                            })
                          }
                        />
                        <span>隐藏悬浮球</span>
                      </label>

                      <button
                        type="button"
                        className="btn-danger"
                        style={{ padding: '4px 10px', fontSize: 12 }}
                        onClick={() => {
                          const nextRules = { ...settings.siteRules };
                          delete nextRules[domain];
                          void persistSettings({ ...settings, siteRules: nextRules }, '已移除站点规则');
                        }}
                      >
                        删除
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>

            <section className="panel-card">
              <div>
                <h2 className="panel-title">本地持久化缓存</h2>
                <p className="panel-subtitle">
                  按「原文 + 目标语言 + 翻译引擎/模型」缓存在浏览器 IndexedDB 中，切换引擎互不干扰，刷新或切换双语/替换模式无需重复请求（上限 5000 条 LRU）。
                </p>
              </div>

              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={settings.advanced.cacheEnabled}
                  onChange={(e) =>
                    persistSettings({
                      ...settings,
                      advanced: { ...settings.advanced, cacheEnabled: e.target.checked },
                    })
                  }
                />
                <span>启用本地译文缓存</span>
              </label>

              <div className="action-row">
                <span className="form-hint">当前本地已缓存：{cacheCount} 条译文</span>
                <button type="button" className="btn-danger" onClick={handleClearCache}>
                  清空本地缓存
                </button>
              </div>
            </section>
          </>
        )}
      </main>
    </div>
  );
};
