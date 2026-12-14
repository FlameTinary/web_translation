import { DEFAULT_SYSTEM_PROMPT, getTargetLanguageEnglishName } from '../shared/constants';
import type {
  AdvancedSettings,
  ApiProfile,
  TargetLang,
  TestConnectionResponse,
} from '../shared/types';
import { isLocalhostUrl, normalizeChatCompletionsUrl } from '../shared/url';

const RETRY_DELAYS_MS = [800, 2000];
const RETRYABLE_STATUSES = new Set([429, 502, 503, 504]);

export class TranslationApiError extends Error {
  code: 'NO_API_KEY' | 'INVALID_CONFIG' | 'AUTH_ERROR' | 'RATE_LIMIT' | 'NETWORK_ERROR' | 'API_ERROR';
  status?: number;

  constructor(
    message: string,
    code: 'NO_API_KEY' | 'INVALID_CONFIG' | 'AUTH_ERROR' | 'RATE_LIMIT' | 'NETWORK_ERROR' | 'API_ERROR',
    status?: number
  ) {
    super(message);
    this.name = 'TranslationApiError';
    this.code = code;
    this.status = status;
  }
}

export function extractJsonObject(raw: string): Record<string, string> | null {
  if (!raw || typeof raw !== 'string') return null;

  // Strip reasoning <think> blocks (DeepSeek-R1, QwQ, etc.)
  let cleaned = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();

  // Strip markdown code fences if present
  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fenceMatch) {
    cleaned = fenceMatch[1].trim();
  }

  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
    return null;
  }

  const slice = cleaned.slice(firstBrace, lastBrace + 1);
  try {
    const parsed = JSON.parse(slice) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }
    const output: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === 'string') {
        output[k] = v;
      } else if (v !== null && v !== undefined) {
        output[k] = String(v);
      }
    }
    return output;
  } catch {
    return null;
  }
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function classifyHttpError(status: number, bodyText: string): TranslationApiError {
  let detail = '';
  try {
    const parsed = JSON.parse(bodyText) as { error?: { message?: string }; message?: string };
    detail = parsed?.error?.message || parsed?.message || '';
  } catch {
    detail = bodyText.slice(0, 180).trim();
  }

  if (status === 401 || status === 403) {
    return new TranslationApiError(
      `API Key 无效或无权限 (${status})${detail ? `: ${detail}` : ''}`,
      'AUTH_ERROR',
      status
    );
  }
  if (status === 404) {
    return new TranslationApiError(
      `接口地址或模型不存在 (404)，请检查 Base URL 与 Model${detail ? `: ${detail}` : ''}`,
      'INVALID_CONFIG',
      status
    );
  }
  if (status === 429) {
    return new TranslationApiError(
      `请求过于频繁或额度不足 (429)${detail ? `: ${detail}` : ''}`,
      'RATE_LIMIT',
      status
    );
  }
  return new TranslationApiError(
    `AI 接口请求失败 (${status})${detail ? `: ${detail}` : ''}`,
    'API_ERROR',
    status
  );
}

interface ChatCompletionResult {
  content: string;
}

async function callChatCompletion(
  endpoint: string,
  apiKey: string,
  model: string,
  messages: Array<{ role: 'system' | 'user'; content: string }>,
  temperature: number,
  signal?: AbortSignal
): Promise<ChatCompletionResult> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (apiKey.trim()) {
    headers.Authorization = `Bearer ${apiKey.trim()}`;
  }

  let lastError: unknown;
  for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: model.trim(),
          temperature,
          messages,
        }),
        signal,
      });

      if (!response.ok) {
        const bodyText = await response.text().catch(() => '');
        const apiError = classifyHttpError(response.status, bodyText);
        if (RETRYABLE_STATUSES.has(response.status) && attempt < RETRY_DELAYS_MS.length) {
          lastError = apiError;
          await sleep(RETRY_DELAYS_MS[attempt], signal);
          continue;
        }
        throw apiError;
      }

      const data = (await response.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = data?.choices?.[0]?.message?.content;
      if (typeof content !== 'string') {
        throw new TranslationApiError('AI 接口返回格式异常：缺少 choices[0].message.content', 'API_ERROR');
      }
      return { content };
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw err;
      }
      if (err instanceof TranslationApiError) {
        if (RETRYABLE_STATUSES.has(err.status ?? 0) && attempt < RETRY_DELAYS_MS.length) {
          lastError = err;
          await sleep(RETRY_DELAYS_MS[attempt], signal);
          continue;
        }
        throw err;
      }

      lastError = err;
      if (attempt < RETRY_DELAYS_MS.length) {
        await sleep(RETRY_DELAYS_MS[attempt], signal);
        continue;
      }
      const message = err instanceof Error ? err.message : String(err);
      throw new TranslationApiError(`网络连接失败：${message}`, 'NETWORK_ERROR');
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new TranslationApiError('翻译请求失败', 'NETWORK_ERROR');
}

function validateProfile(profile: Pick<ApiProfile, 'baseUrl' | 'apiKey' | 'model'>): string {
  if (!profile.baseUrl.trim()) {
    throw new TranslationApiError('请先填写 Base URL', 'INVALID_CONFIG');
  }
  if (!profile.model.trim()) {
    throw new TranslationApiError('请先填写 Model 名称', 'INVALID_CONFIG');
  }
  if (!profile.apiKey.trim() && !isLocalhostUrl(profile.baseUrl)) {
    throw new TranslationApiError('请先配置 AI API Key', 'NO_API_KEY');
  }
  try {
    return normalizeChatCompletionsUrl(profile.baseUrl);
  } catch (err) {
    throw new TranslationApiError(
      err instanceof Error ? err.message : '无效的 Base URL',
      'INVALID_CONFIG'
    );
  }
}

async function translateSingleFallback(
  endpoint: string,
  profile: ApiProfile,
  text: string,
  targetLang: TargetLang,
  temperature: number,
  signal?: AbortSignal
): Promise<string> {
  const targetLangName = getTargetLanguageEnglishName(targetLang);
  const { content } = await callChatCompletion(
    endpoint,
    profile.apiKey,
    profile.model,
    [
      {
        role: 'system',
        content: `Translate the user text into ${targetLangName}. Preserve any <tN>...</tN> and <xN/> inline tags verbatim. Output ONLY the translated text without quotes or commentary.`,
      },
      {
        role: 'user',
        content: text,
      },
    ],
    temperature,
    signal
  );

  return content.replace(/<think>[\s\S]*?<\/think>/gi, '').trim() || text;
}

export async function translateBatchWithAI(params: {
  items: string[];
  targetLang: TargetLang;
  profile: ApiProfile;
  advanced: AdvancedSettings;
  signal?: AbortSignal;
}): Promise<string[]> {
  const { items, targetLang, profile, advanced, signal } = params;
  if (items.length === 0) return [];

  const endpoint = validateProfile(profile);
  const targetLangName = getTargetLanguageEnglishName(targetLang);

  // Single item can still use JSON or direct prompt; using JSON keeps behavior uniform
  const payloadObj: Record<string, string> = {};
  for (let i = 0; i < items.length; i++) {
    payloadObj[String(i)] = items[i];
  }

  const basePrompt = advanced.customPrompt?.trim() || DEFAULT_SYSTEM_PROMPT;
  const systemMessage = `${basePrompt}\n\nTarget language: ${targetLangName} (${targetLang}).`;
  const userMessage = `Translate every value in this JSON object and return ONLY a JSON object with the exact same keys:\n${JSON.stringify(payloadObj)}`;

  const { content } = await callChatCompletion(
    endpoint,
    profile.apiKey,
    profile.model,
    [
      { role: 'system', content: systemMessage },
      { role: 'user', content: userMessage },
    ],
    advanced.temperature,
    signal
  );

  const parsed = extractJsonObject(content);
  const results = new Array<string>(items.length);
  const missingIndices: number[] = [];

  for (let i = 0; i < items.length; i++) {
    const val = parsed?.[String(i)];
    if (typeof val === 'string' && val.trim().length > 0) {
      results[i] = val.trim();
    } else {
      missingIndices.push(i);
    }
  }

  // Fallback per missing item so partial/malformed batch JSON never drops translations
  for (const idx of missingIndices) {
    results[idx] = await translateSingleFallback(
      endpoint,
      profile,
      items[idx],
      targetLang,
      advanced.temperature,
      signal
    );
  }

  return results;
}

export async function testConnection(params: {
  baseUrl: string;
  apiKey: string;
  model: string;
}): Promise<TestConnectionResponse> {
  const start = Date.now();
  try {
    const endpoint = validateProfile(params);
    const { content } = await callChatCompletion(
      endpoint,
      params.apiKey,
      params.model,
      [
        {
          role: 'system',
          content: 'Translate the text to Simplified Chinese. Output only the translation.',
        },
        {
          role: 'user',
          content: 'Hello, world!',
        },
      ],
      0.1
    );
    const sample = content.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
    return {
      ok: true,
      latencyMs: Date.now() - start,
      sample: sample || '连接成功',
    };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - start,
      error: err instanceof Error ? err.message : '连接测试失败',
    };
  }
}
