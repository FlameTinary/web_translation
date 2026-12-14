import { afterEach, describe, expect, it, vi } from 'vitest';
import { translateBatchWithGoogle } from '../src/background/googleTranslator';
import { translateBatchWithMicrosoft } from '../src/background/microsoftTranslator';
import {
  decodeHtmlToInlineTags,
  decodePlainMtToInlineTags,
  encodeInlineTagsForPlainMt,
  encodeInlineTagsToHtml,
} from '../src/shared/mtTagCodec';

describe('mtTagCodec', () => {
  it('round-trips nested inline tags and opaque nodes via HTML spans', () => {
    const src = 'Click <t0>Apply <t1>now</t1></t0> & run <x0/> (< 5s).';
    const html = encodeInlineTagsToHtml(src);
    expect(html).toContain('<span data-t="0">');
    expect(html).toContain('<span data-t="1">');
    expect(html).toContain('__WTX0__');
    expect(html).toContain('&amp;');
    expect(html).toContain('&lt; 5s');

    const decoded = decodeHtmlToInlineTags(
      '<span data-t="0">立即<span data-t="1">申请</span></span> &amp; 运行 <span class="notranslate" translate="no">__WTX0__</span> (&lt; 5秒)。'
    );
    expect(decoded).toBe('<t0>立即<t1>申请</t1></t0> & 运行 <x0/> (< 5秒)。');
  });

  it('round-trips plain-text markers and normalizes Google punctuation/spaces', () => {
    const src = 'Read <t0>docs</t0> or <x0/>.';
    const encoded = encodeInlineTagsForPlainMt(src);
    expect(encoded).toBe('Read [[T0]]docs[[/T0]] or [[X0]].');

    const noisyResponse = '阅读 【【 T 0 】】 文档 [[ / T 0 ]] 或 [[ X 0 ]] 。';
    expect(decodePlainMtToInlineTags(noisyResponse)).toBe('阅读 <t0> 文档 </t0> 或 <x0/> 。');
  });
});

describe('translateBatchWithMicrosoft', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('calls authorization-free Edge translatetext endpoint, retries on 429, and preserves inline markers', async () => {
    let attempts = 0;

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      expect(url).toBe(
        'https://edge.microsoft.com/translate/translatetext?from=&to=zh-Hans&isEnterpriseClient=false'
      );
      expect(url).not.toContain('/translate/auth');

      const body = JSON.parse(String(init?.body)) as string[];
      expect(body).toEqual(['Software Engineer', 'Please read [[T0]]this guide[[/T0]].']);

      attempts += 1;
      if (attempts === 1) {
        return new Response('Too Many Requests', { status: 429 });
      }
      return new Response(
        JSON.stringify([
          { translations: [{ text: '软件工程师' }] },
          { translations: [{ text: '请阅读 [[T0]]本指南[[/T0]]。' }] },
        ]),
        { status: 200 }
      );
    });

    vi.stubGlobal('fetch', fetchMock);

    const res = await translateBatchWithMicrosoft({
      items: ['Software Engineer', 'Please read <t0>this guide</t0>.'],
      targetLang: 'zh-CN',
      config: { customEndpoint: '', apiKey: '', region: '' },
    });

    expect(res).toEqual(['软件工程师', '请阅读 <t0>本指南</t0>。']);
    expect(attempts).toBe(2);
  });

  it('uses Azure Subscription Key and Region headers when apiKey is configured', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      expect(url).toContain('api.cognitive.microsofttranslator.com/translate');
      expect(url).toContain('to=zh-Hant');
      const headers = init?.headers as Record<string, string>;
      expect(headers['Ocp-Apim-Subscription-Key']).toBe('test-azure-placeholder');
      expect(headers['Ocp-Apim-Subscription-Region']).toBe('eastasia');
      return new Response(JSON.stringify([{ translations: [{ text: '你好，世界！' }] }]), {
        status: 200,
      });
    });

    vi.stubGlobal('fetch', fetchMock);

    const res = await translateBatchWithMicrosoft({
      items: ['Hello, world!'],
      targetLang: 'zh-TW',
      config: { customEndpoint: '', apiKey: 'test-azure-placeholder', region: 'eastasia' },
    });

    expect(res).toEqual(['你好，世界！']);
  });
});

describe('translateBatchWithGoogle', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('translates batches via free translate_a/t and preserves inline markers', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      expect(url).toContain('translate.googleapis.com/translate_a/t');
      return new Response(
        JSON.stringify([
          ['软件工程师', 'en'],
          ['请查看 [[T0]]文档[[/T0]]。', 'en'],
        ]),
        { status: 200 }
      );
    });

    vi.stubGlobal('fetch', fetchMock);

    const res = await translateBatchWithGoogle({
      items: ['Software Engineer', 'See <t0>docs</t0>.'],
      targetLang: 'zh-CN',
      config: { customEndpoint: '', apiKey: '' },
    });

    expect(res).toEqual(['软件工程师', '请查看 <t0>文档</t0>。']);
  });

  it('falls back to translate_a/single when translate_a/t returns 404', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/translate_a/t')) {
        return new Response('Not Found', { status: 404 });
      }
      expect(url).toContain('/translate_a/single');
      return new Response(JSON.stringify([[['你好，世界！', 'Hello, world!']]]), {
        status: 200,
      });
    });

    vi.stubGlobal('fetch', fetchMock);

    const res = await translateBatchWithGoogle({
      items: ['Hello, world!'],
      targetLang: 'zh-CN',
      config: { customEndpoint: 'https://mirror.example.com', apiKey: '' },
    });

    expect(res).toEqual(['你好，世界！']);
  });

  it('uses Google Cloud Translation API v2 with HTML format when apiKey is set', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      expect(url).toContain('translation.googleapis.com/language/translate/v2');
      expect(url).toContain('key=test-gcp-placeholder');
      const body = JSON.parse(String(init?.body)) as { format: string; target: string };
      expect(body.format).toBe('html');
      expect(body.target).toBe('zh-CN');
      return new Response(
        JSON.stringify({
          data: {
            translations: [{ translatedText: '<span data-t="0">立即申请</span>' }],
          },
        }),
        { status: 200 }
      );
    });

    vi.stubGlobal('fetch', fetchMock);

    const res = await translateBatchWithGoogle({
      items: ['<t0>Apply now</t0>'],
      targetLang: 'zh-CN',
      config: { customEndpoint: '', apiKey: 'test-gcp-placeholder' },
    });

    expect(res).toEqual(['<t0>立即申请</t0>']);
  });
});
