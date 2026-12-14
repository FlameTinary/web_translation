import { DEFAULT_SETTINGS } from './constants';
import type { ApiProfile, ExtensionSettings, SiteRule } from './types';

const STORAGE_KEY = 'wt_settings_v1';

function mergeSettings(raw: Partial<ExtensionSettings> | undefined): ExtensionSettings {
  if (!raw || typeof raw !== 'object') {
    return structuredClone(DEFAULT_SETTINGS);
  }

  const profiles =
    Array.isArray(raw.profiles) && raw.profiles.length > 0
      ? raw.profiles.map((p) => ({
          id: String(p.id || `profile-${Date.now()}`),
          name: String(p.name || '未命名配置'),
          baseUrl: String(p.baseUrl ?? ''),
          apiKey: String(p.apiKey ?? ''),
          model: String(p.model ?? ''),
        }))
      : structuredClone(DEFAULT_SETTINGS.profiles);

  const activeProfileId = profiles.some((p) => p.id === raw.activeProfileId)
    ? (raw.activeProfileId as string)
    : profiles[0].id;

  const engine =
    raw.engine === 'microsoft' || raw.engine === 'google' || raw.engine === 'ai'
      ? raw.engine
      : DEFAULT_SETTINGS.engine;

  return {
    engine,
    microsoftConfig: {
      customEndpoint: String(raw.microsoftConfig?.customEndpoint ?? ''),
      apiKey: String(raw.microsoftConfig?.apiKey ?? ''),
      region: String(raw.microsoftConfig?.region ?? ''),
    },
    googleConfig: {
      customEndpoint: String(raw.googleConfig?.customEndpoint ?? ''),
      apiKey: String(raw.googleConfig?.apiKey ?? ''),
    },
    profiles,
    activeProfileId,
    defaultMode: raw.defaultMode === 'replace' ? 'replace' : 'bilingual',
    targetLang: raw.targetLang ?? DEFAULT_SETTINGS.targetLang,
    bilingualStyle: raw.bilingualStyle ?? DEFAULT_SETTINGS.bilingualStyle,
    translateHeaderNav: raw.translateHeaderNav ?? DEFAULT_SETTINGS.translateHeaderNav,
    floatingBall: {
      enabled: raw.floatingBall?.enabled ?? DEFAULT_SETTINGS.floatingBall.enabled,
      topPercent:
        typeof raw.floatingBall?.topPercent === 'number'
          ? Math.min(92, Math.max(8, raw.floatingBall.topPercent))
          : DEFAULT_SETTINGS.floatingBall.topPercent,
    },
    advanced: {
      customPrompt: raw.advanced?.customPrompt || DEFAULT_SETTINGS.advanced.customPrompt,
      concurrency:
        typeof raw.advanced?.concurrency === 'number'
          ? Math.min(8, Math.max(1, Math.round(raw.advanced.concurrency)))
          : DEFAULT_SETTINGS.advanced.concurrency,
      batchSize:
        typeof raw.advanced?.batchSize === 'number'
          ? Math.min(25, Math.max(1, Math.round(raw.advanced.batchSize)))
          : DEFAULT_SETTINGS.advanced.batchSize,
      temperature:
        typeof raw.advanced?.temperature === 'number'
          ? Math.min(1, Math.max(0, raw.advanced.temperature))
          : DEFAULT_SETTINGS.advanced.temperature,
      cacheEnabled: raw.advanced?.cacheEnabled ?? DEFAULT_SETTINGS.advanced.cacheEnabled,
    },
    siteRules: raw.siteRules && typeof raw.siteRules === 'object' ? { ...raw.siteRules } : {},
  };
}

export async function getSettings(): Promise<ExtensionSettings> {
  const result = await chrome.storage.local.get(STORAGE_KEY);
  return mergeSettings(result[STORAGE_KEY] as Partial<ExtensionSettings> | undefined);
}

export async function saveSettings(next: ExtensionSettings): Promise<ExtensionSettings> {
  const normalized = mergeSettings(next);
  await chrome.storage.local.set({ [STORAGE_KEY]: normalized });
  return normalized;
}

export async function updateSettings(
  updater: (current: ExtensionSettings) => ExtensionSettings
): Promise<ExtensionSettings> {
  const current = await getSettings();
  const next = updater(current);
  return saveSettings(next);
}

export async function updateSiteRule(
  hostname: string,
  patch: Partial<SiteRule>
): Promise<ExtensionSettings> {
  return updateSettings((current) => {
    const existing = current.siteRules[hostname] ?? {};
    const merged: SiteRule = { ...existing, ...patch };
    const nextRules = { ...current.siteRules };
    if (!merged.autoTranslate && !merged.neverTranslate && !merged.hideFloatingBall) {
      delete nextRules[hostname];
    } else {
      nextRules[hostname] = merged;
    }
    return { ...current, siteRules: nextRules };
  });
}

export function getActiveProfile(settings: ExtensionSettings): ApiProfile {
  return (
    settings.profiles.find((p) => p.id === settings.activeProfileId) ??
    settings.profiles[0] ??
    DEFAULT_SETTINGS.profiles[0]
  );
}

export function onSettingsChanged(callback: (settings: ExtensionSettings) => void): () => void {
  const listener = (
    changes: Record<string, chrome.storage.StorageChange>,
    areaName: string
  ) => {
    if (areaName !== 'local' || !changes[STORAGE_KEY]) return;
    callback(mergeSettings(changes[STORAGE_KEY].newValue as Partial<ExtensionSettings> | undefined));
  };
  chrome.storage.onChanged.addListener(listener);
  return () => chrome.storage.onChanged.removeListener(listener);
}
