import { getActiveProfile, getSettings } from '../shared/storage';
import type {
  CacheStatsResponse,
  ErrorResponse,
  RuntimeMessage,
  TargetLang,
  TranslateBatchResponse,
  TranslationEngine,
} from '../shared/types';
import {
  clearCache,
  getCachedTranslations,
  getCacheStats,
  makeCacheKey,
  setCachedTranslations,
} from './cache';
import { testGoogleConnection, translateBatchWithGoogle } from './googleTranslator';
import { testMicrosoftConnection, translateBatchWithMicrosoft } from './microsoftTranslator';
import { testConnection, translateBatchWithAI, TranslationApiError } from './translator';

function getCacheNamespace(engine: TranslationEngine, aiModel: string): string {
  if (engine === 'ai') return `engine:ai:${aiModel}`;
  return `engine:${engine}`;
}

async function handleTranslateBatch(
  items: string[],
  targetLang: TargetLang
): Promise<TranslateBatchResponse | ErrorResponse> {
  let activeEngine: TranslationEngine = 'microsoft';
  try {
    const settings = await getSettings();
    activeEngine = settings.engine;
    const profile = getActiveProfile(settings);

    if (items.length === 0) {
      return { ok: true, translations: [], cacheHits: 0 };
    }

    const useCache = settings.advanced.cacheEnabled;
    const cacheNamespace = getCacheNamespace(activeEngine, profile.model);
    let keys: string[] = [];
    let cachedMap = new Map<string, string>();

    if (useCache) {
      keys = await Promise.all(
        items.map((text) => makeCacheKey(cacheNamespace, targetLang, text))
      );
      cachedMap = await getCachedTranslations(keys);
    }

    const results = new Array<string>(items.length);
    const missIndices: number[] = [];
    const missTexts: string[] = [];

    for (let i = 0; i < items.length; i++) {
      const hit = useCache ? cachedMap.get(keys[i]) : undefined;
      if (hit !== undefined) {
        results[i] = hit;
      } else {
        missIndices.push(i);
        missTexts.push(items[i]);
      }
    }

    if (missTexts.length > 0) {
      let translatedMisses: string[];
      if (activeEngine === 'microsoft') {
        translatedMisses = await translateBatchWithMicrosoft({
          items: missTexts,
          targetLang,
          config: settings.microsoftConfig,
        });
      } else if (activeEngine === 'google') {
        translatedMisses = await translateBatchWithGoogle({
          items: missTexts,
          targetLang,
          config: settings.googleConfig,
        });
      } else {
        translatedMisses = await translateBatchWithAI({
          items: missTexts,
          targetLang,
          profile,
          advanced: settings.advanced,
        });
      }

      const toCache: Array<{ key: string; translation: string }> = [];
      for (let j = 0; j < missIndices.length; j++) {
        const origIdx = missIndices[j];
        const translated = translatedMisses[j];
        results[origIdx] = translated;
        if (useCache && keys[origIdx]) {
          toCache.push({ key: keys[origIdx], translation: translated });
        }
      }

      if (toCache.length > 0) {
        await setCachedTranslations(toCache);
      }
    }

    return {
      ok: true,
      translations: results,
      cacheHits: items.length - missIndices.length,
    };
  } catch (err) {
    if (err instanceof TranslationApiError) {
      return {
        ok: false,
        code: err.code,
        error: err.message,
        failedEngine: activeEngine,
      };
    }
    return {
      ok: false,
      code: 'API_ERROR',
      error: err instanceof Error ? err.message : '翻译请求失败',
      failedEngine: activeEngine,
    };
  }
}

chrome.runtime.onMessage.addListener(
  (message: RuntimeMessage, _sender, sendResponse: (response: unknown) => void) => {
    if (!message || typeof message !== 'object') return false;

    switch (message.type) {
      case 'TRANSLATE_BATCH': {
        void handleTranslateBatch(message.items, message.targetLang).then(sendResponse);
        return true;
      }
      case 'TEST_CONNECTION': {
        void testConnection({
          baseUrl: message.baseUrl,
          apiKey: message.apiKey,
          model: message.model,
        }).then(sendResponse);
        return true;
      }
      case 'TEST_ENGINE_CONNECTION': {
        if (message.engine === 'microsoft') {
          void testMicrosoftConnection(message.microsoftConfig).then(sendResponse);
        } else {
          void testGoogleConnection(message.googleConfig).then(sendResponse);
        }
        return true;
      }
      case 'GET_CACHE_STATS': {
        void getCacheStats().then((stats) =>
          sendResponse({ ok: true, count: stats.count } satisfies CacheStatsResponse)
        );
        return true;
      }
      case 'CLEAR_CACHE': {
        void clearCache().then(() => sendResponse({ ok: true }));
        return true;
      }
      case 'OPEN_OPTIONS': {
        void chrome.runtime.openOptionsPage().then(() => sendResponse({ ok: true }));
        return true;
      }
      default:
        return false;
    }
  }
);

chrome.commands?.onCommand.addListener(async (command) => {
  if (command !== 'toggle-translate') return;
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.id !== undefined) {
      await chrome.tabs.sendMessage(tab.id, { type: 'TOGGLE_TRANSLATE' } satisfies RuntimeMessage);
    }
  } catch {
    // Active tab may be a restricted chrome:// page without content script
  }
});
