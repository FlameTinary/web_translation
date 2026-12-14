import { toGoogleLang } from '../shared/constants';
import {
  decodeHtmlToInlineTags,
  decodePlainMtToInlineTags,
  encodeInlineTagsForPlainMt,
  encodeInlineTagsToHtml,
} from '../shared/mtTagCodec';
import type {
  GoogleServiceConfig,
  TargetLang,
  TestConnectionResponse,
} from '../shared/types';
import { TranslationApiError } from './translator';

const GOOGLE_FREE_BASE = 'https://translate.googleapis.com';
const GOOGLE_CLOUD_V2_URL = 'https://translation.googleapis.com/language/translate/v2';
const REQUEST_TIMEOUT_MS = 12000;
const RETRY_DELAYS_MS = [600];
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
        '连接谷歌翻译超时或网络不可达，请检查代理或切换至微软翻译',
        'NETWORK_ERROR'
      );
    }
    const msg = err instanceof Error ? err.message : String(err);
    throw new TranslationApiError(
      `连接谷歌翻译失败（${msg}），请检查代理或切换至微软翻译`,
      'NETWORK_ERROR'
    );
  } finally {
    clearTimeout(timer);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function translateWithCloudV2(
  items: string[],
  targetLang: TargetLang,
  config: GoogleServiceConfig
): Promise<string[]> {
  const glLang = toGoogleLang(targetLang);
  const base = (config.customEndpoint.trim() || GOOGLE_CLOUD_V2_URL).replace(/\/+$/, '');
  const sep = base.includes('?') ? '&' : '?';
  const endpoint = `${base}${sep}key=${encodeURIComponent(config.apiKey.trim())}`;
  const htmlItems = items.map(encodeInlineTagsToHtml);

  const res = await fetchWithTimeout(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      q: htmlItems,
      target: glLang,
      format: 'html',
    }),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => '');
    if (res.status === 400 || res.status === 401 || res.status === 403) {
      throw new TranslationApiError(
        `谷歌 Cloud API Key 无效或无权限 (${res.status})${body ? `: ${body.slice(0, 140)}` : ''}`,
        'AUTH_ERROR',
        res.status
      );
    }
    throw new TranslationApiError(
      `谷歌 Cloud API 错误 (${res.status})${body ? `: ${body.slice(0, 140)}` : ''}`,
      'API_ERROR',
      res.status
    );
  }

  const data = (await res.json()) as {
    data?: { translations?: Array<{ translatedText?: string }> };
    translations?: Array<{ translatedText?: string }>;
  };

  const list = data?.data?.translations ?? data?.translations;
  if (!Array.isArray(list) || list.length !== items.length) {
    throw new TranslationApiError('谷歌 Cloud API 返回格式异常', 'API_ERROR');
  }

  return list.map((entry, idx) => {
    const raw = entry?.translatedText;
    if (typeof raw !== 'string') return items[idx];
    return decodeHtmlToInlineTags(raw) || items[idx];
  });
}

function parseFreeBatchResponse(raw: unknown, expectedCount: number): string[] | null {
  if (expectedCount === 1) {
    if (typeof raw === 'string') return [raw];
    if (Array.isArray(raw) && raw.length > 0) {
      if (typeof raw[0] === 'string') return [raw[0]];
      if (Array.isArray(raw[0]) && typeof raw[0][0] === 'string') return [raw[0][0]];
    }
    return null;
  }

  if (!Array.isArray(raw) || raw.length !== expectedCount) {
    return null;
  }

  const output: string[] = [];
  for (const item of raw) {
    if (typeof item === 'string') {
      output.push(item);
    } else if (Array.isArray(item) && typeof item[0] === 'string') {
      output.push(item[0]);
    } else {
      return null;
    }
  }
  return output;
}

async function translateSingleFreeFallback(
  base: string,
  glLang: string,
  encodedText: string
): Promise<string> {
  const url = `${base}/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(glLang)}&dt=t&q=${encodeURIComponent(encodedText)}`;
  const res = await fetchWithTimeout(url, { method: 'GET' });
  if (!res.ok) {
    throw new TranslationApiError(
      `谷歌翻译请求失败 (${res.status})`,
      res.status === 429 ? 'RATE_LIMIT' : 'API_ERROR',
      res.status
    );
  }
  const data = (await res.json()) as [Array<[string, ...unknown[]]>, ...unknown[]];
  const segments = data?.[0];
  if (!Array.isArray(segments)) {
    throw new TranslationApiError('谷歌翻译返回格式异常', 'API_ERROR');
  }
  return segments.map((seg) => (typeof seg?.[0] === 'string' ? seg[0] : '')).join('');
}

async function translateFreeBatch(
  items: string[],
  targetLang: TargetLang,
  config: GoogleServiceConfig
): Promise<string[]> {
  const glLang = toGoogleLang(targetLang);
  const base = (config.customEndpoint.trim() || GOOGLE_FREE_BASE).replace(/\/+$/, '');
  const encodedItems = items.map(encodeInlineTagsForPlainMt);

  const params = new URLSearchParams();
  for (const text of encodedItems) {
    params.append('q', text);
  }

  const batchUrl = `${base}/translate_a/t?client=dict-chrome-ex&sl=auto&tl=${encodeURIComponent(glLang)}`;

  for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
    const res = await fetchWithTimeout(batchUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
      },
      body: params.toString(),
    });

    if (RETRYABLE_STATUSES.has(res.status) && attempt < RETRY_DELAYS_MS.length) {
      await sleep(RETRY_DELAYS_MS[attempt]);
      continue;
    }

    if (res.ok) {
      const rawJson = (await res.json().catch(() => null)) as unknown;
      const parsed = parseFreeBatchResponse(rawJson, encodedItems.length);
      if (parsed) {
        return parsed.map((text, idx) => decodePlainMtToInlineTags(text) || items[idx]);
      }
    }

    // Fallback to translate_a/single on 400/404 or unexpected batch response shape
    if (res.status === 400 || res.status === 404 || res.ok) {
      const fallbackResults: string[] = [];
      for (let i = 0; i < encodedItems.length; i++) {
        const translated = await translateSingleFreeFallback(base, glLang, encodedItems[i]);
        fallbackResults.push(decodePlainMtToInlineTags(translated) || items[i]);
      }
      return fallbackResults;
    }

    if (res.status === 429) {
      throw new TranslationApiError('谷歌翻译请求过于频繁 (429)，请稍后再试或切换微软翻译', 'RATE_LIMIT', 429);
    }

    throw new TranslationApiError(`谷歌翻译接口错误 (${res.status})`, 'API_ERROR', res.status);
  }

  throw new TranslationApiError('谷歌翻译请求失败', 'API_ERROR');
}

export async function translateBatchWithGoogle(params: {
  items: string[];
  targetLang: TargetLang;
  config: GoogleServiceConfig;
}): Promise<string[]> {
  const { items, targetLang, config } = params;
  if (items.length === 0) return [];

  if (config.apiKey.trim()) {
    return translateWithCloudV2(items, targetLang, config);
  }
  return translateFreeBatch(items, targetLang, config);
}

export async function testGoogleConnection(
  config: GoogleServiceConfig
): Promise<TestConnectionResponse> {
  const start = Date.now();
  try {
    const [sample] = await translateBatchWithGoogle({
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
      error: err instanceof Error ? err.message : '谷歌翻译连接测试失败',
    };
  }
}
