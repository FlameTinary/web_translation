import { afterEach, describe, expect, it, vi } from 'vitest';
import { extractJsonObject, translateBatchWithAI } from '../src/background/translator';
import { DEFAULT_SETTINGS } from '../src/shared/constants';
import { normalizeChatCompletionsUrl } from '../src/shared/url';

describe('URL normalization & JSON parsing', () => {
  it('normalizes OpenAI-compatible base URLs accurately', () => {
    expect(normalizeChatCompletionsUrl('https://api.deepseek.com')).toBe(
      'https://api.deepseek.com/v1/chat/completions'
    );
    expect(normalizeChatCompletionsUrl('https://api.deepseek.com/v1/')).toBe(
      'https://api.deepseek.com/v1/chat/completions'
    );
    expect(normalizeChatCompletionsUrl('https://api.deepseek.com/v1/chat/completions')).toBe(
      'https://api.deepseek.com/v1/chat/completions'
    );
    expect(normalizeChatCompletionsUrl('https://proxy.example.com/openai')).toBe(
      'https://proxy.example.com/openai/chat/completions'
    );
  });

  it('extracts JSON from reasoning <think> tags and markdown code fences', () => {
    const raw = `<think>Let me translate carefully...</think>
\`\`\`json
{
  "0": "软件工程师",
  "1": "立即申请"
}
\`\`\``;
    expect(extractJsonObject(raw)).toEqual({
      '0': '软件工程师',
      '1': '立即申请',
    });
  });
});

describe('translateBatchWithAI', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('retries on 429 and falls back to single-item request when batch key is missing', async () => {
    let callCount = 0;
    const fetchMock = vi.fn(async () => {
      callCount += 1;
      if (callCount === 1) {
        return new Response(JSON.stringify({ error: { message: 'rate limit' } }), {
          status: 429,
        });
      }
      if (callCount === 2) {
        // Batch response intentionally missing key "1"
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: '{"0":"概述"}' } }],
          }),
          { status: 200 }
        );
      }
      // Single-item fallback for key "1"
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: '立即申请' } }],
        }),
        { status: 200 }
      );
    });

    vi.stubGlobal('fetch', fetchMock);

    const results = await translateBatchWithAI({
      items: ['Overview', 'Apply now'],
      targetLang: 'zh-CN',
      profile: {
        id: 'test',
        name: 'DeepSeek',
        baseUrl: 'https://api.deepseek.com/v1',
        apiKey: 'test-placeholder-key',
        model: 'deepseek-chat',
      },
      advanced: DEFAULT_SETTINGS.advanced,
    });

    expect(results).toEqual(['概述', '立即申请']);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});
