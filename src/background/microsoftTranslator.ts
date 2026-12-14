import { toMicrosoftLang } from '../shared/constants';
import {
  decodeHtmlToInlineTags,
  decodePlainMtToInlineTags,
  encodeInlineTagsForPlainMt,
  encodeInlineTagsToHtml,
} from '../shared/mtTagCodec';
import type {
  MicrosoftServiceConfig,
  TargetLang,
  TestConnectionResponse,
} from '../shared/types';
import { TranslationApiError } from './translator';

const EDGE_DIRECT_TRANSLATE_URL = 'https://edge.microsoft.com/translate/translatetext';
const AZURE_TRANSLATE_BASE = 'https://api.cognitive.microsofttranslator.com';
const REQUEST_TIMEOUT_MS = 15000;
const RETRY_DELAYS_MS = [700, 1600];
const RETRYABLE_STATUSES = new Set([429, 502, 503, 504]);

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = REQUEST_TIMEOUT_MS
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new TranslationApiError(
        '微软翻译请求超时，请检查网络连接',
        'NETWORK_ERROR'
      );
    }
    const msg = err instanceof Error ? err.message : String(err);
    throw new TranslationApiError(`微软翻译网络请求失败：${msg}`, 'NETWORK_ERROR');
  } finally {
    clearTimeout(timer);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function buildEdgeDirectEndpoint(customEndpoint: string, targetLang: TargetLang): string {
  const base = (customEndpoint.trim() || EDGE_DIRECT_TRANSLATE_URL).replace(/\/+$/, '');
  const msLang = toMicrosoftLang(targetLang);
  const sep = base.includes('?') ? '&' : '?';
  return `${base}${sep}from=&to=${encodeURIComponent(msLang)}&isEnterpriseClient=false`;
}

function buildAzureEndpoint(customEndpoint: string, targetLang: TargetLang): string {
  const base = (customEndpoint.trim() || AZURE_TRANSLATE_BASE).replace(/\/+$/, '');
  const pathUrl = base.endsWith('/translate') ? base : `${base}/translate`;
  const msLang = toMicrosoftLang(targetLang);
  const sep = pathUrl.includes('?') ? '&' : '?';
  return `${pathUrl}${sep}api-version=3.0&to=${encodeURIComponent(msLang)}&textType=html`;
}

export async function translateBatchWithMicrosoft(params: {
  items: string[];
  targetLang: TargetLang;
  config: MicrosoftServiceConfig;
}): Promise<string[]> {
  const { items, targetLang, config } = params;
  if (items.length === 0) return [];

  const hasAzureKey = Boolean(config.apiKey.trim());
  const endpoint = hasAzureKey
    ? buildAzureEndpoint(config.customEndpoint, targetLang)
    : buildEdgeDirectEndpoint(config.customEndpoint, targetLang);

  const encodedBody = hasAzureKey
    ? JSON.stringify(items.map((text) => ({ Text: encodeInlineTagsToHtml(text) })))
    : JSON.stringify(items.map(encodeInlineTagsForPlainMt));

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };

  if (hasAzureKey) {
    headers['Ocp-Apim-Subscription-Key'] = config.apiKey.trim();
    if (config.region.trim()) {
      headers['Ocp-Apim-Subscription-Region'] = config.region.trim();
    }
  }

  for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
    const res = await fetchWithTimeout(endpoint, {
      method: 'POST',
      headers,
      body: encodedBody,
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      if (RETRYABLE_STATUSES.has(res.status) && attempt < RETRY_DELAYS_MS.length) {
        await sleep(RETRY_DELAYS_MS[attempt]);
        continue;
      }
      if (res.status === 401 || res.status === 403) {
        throw new TranslationApiError(
          `微软翻译鉴权失败 (${res.status})${errBody ? `: ${errBody.slice(0, 140)}` : ''}`,
          'AUTH_ERROR',
          res.status
        );
      }
      if (res.status === 429) {
        throw new TranslationApiError('微软翻译请求过于频繁 (429)，请稍后再试', 'RATE_LIMIT', 429);
      }
      throw new TranslationApiError(
        `微软翻译接口错误 (${res.status})${errBody ? `: ${errBody.slice(0, 140)}` : ''}`,
        'API_ERROR',
        res.status
      );
    }

    const data = (await res.json()) as Array<{
      translations?: Array<{ text?: string }>;
    }>;

    if (!Array.isArray(data) || data.length !== items.length) {
      throw new TranslationApiError('微软翻译返回数据结构异常', 'API_ERROR');
    }

    return data.map((entry, idx) => {
      const rawText = entry?.translations?.[0]?.text;
      if (typeof rawText !== 'string') return items[idx];
      const decoded = hasAzureKey
        ? decodeHtmlToInlineTags(rawText)
        : decodePlainMtToInlineTags(rawText);
      return decoded || items[idx];
    });
  }

  throw new TranslationApiError('微软翻译请求失败', 'API_ERROR');
}

export async function testMicrosoftConnection(
  config: MicrosoftServiceConfig
): Promise<TestConnectionResponse> {
  const start = Date.now();
  try {
    const [sample] = await translateBatchWithMicrosoft({
      items: ['Hello, world!'],
      targetLang: 'zh-CN',
      config,
    });
    return {
      ok: true,
      latencyMs: Date.now() - start,
      sample: sample || '你好，世界！',
    };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - start,
      error: err instanceof Error ? err.message : '微软翻译连接测试失败',
    };
  }
}
