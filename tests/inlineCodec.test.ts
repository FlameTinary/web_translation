import { describe, expect, it } from 'vitest';
import { deserializeToFragment, serializeInlineNodes } from '../src/content/inlineCodec';

describe('inlineCodec', () => {
  it('round-trips inline links, bold tags, and opaque <code> elements safely', () => {
    const container = document.createElement('p');
    container.innerHTML =
      'Click <a id="apply-link" href="https://example.com" target="_blank">Apply <strong>now</strong></a> or run <code>npm test</code>.';

    const codec = serializeInlineNodes(Array.from(container.childNodes));
    expect(codec.text).toBe('Click <t0>Apply <t1>now</t1></t0> or run <x0/>.');

    const frag = deserializeToFragment(
      '点击 <t0><t1>立即</t1>申请</t0> 或运行 <x0/>。',
      codec,
      document,
      true
    );

    const out = document.createElement('p');
    out.appendChild(frag);

    const link = out.querySelector('a');
    expect(link).not.toBeNull();
    expect(link?.getAttribute('href')).toBe('https://example.com');
    expect(link?.getAttribute('target')).toBe('_blank');
    // Bilingual mode strips duplicate IDs
    expect(link?.hasAttribute('id')).toBe(false);
    expect(out.querySelector('strong')?.textContent).toBe('立即');
    expect(out.querySelector('code')?.textContent).toBe('npm test');
    expect(out.textContent).toBe('点击 立即申请 或运行 npm test。');
  });

  it('neutralizes XSS payloads returned by an untrusted LLM response', () => {
    const container = document.createElement('p');
    container.textContent = 'Hello world';
    const codec = serializeInlineNodes(Array.from(container.childNodes));

    const malicious = '你好 <script>window.hacked=true</script><img src=x onerror="alert(1)">';
    const frag = deserializeToFragment(malicious, codec, document, true);
    const out = document.createElement('div');
    out.appendChild(frag);

    expect(out.querySelector('script')).toBeNull();
    expect(out.querySelector('img')).toBeNull();
    expect(out.textContent).toContain('<script>');
  });

  it('handles malformed or unclosed tag tokens gracefully', () => {
    const container = document.createElement('p');
    container.innerHTML = 'See <strong>overview</strong>';
    const codec = serializeInlineNodes(Array.from(container.childNodes));

    const frag = deserializeToFragment('查看 <t0>概述</t99>', codec, document, true);
    const out = document.createElement('div');
    out.appendChild(frag);
    expect(out.querySelector('strong')?.textContent).toBe('概述');
  });

  it('completely skips nested script, style, template, noscript, and hidden elements', () => {
    const container = document.createElement('p');
    container.innerHTML =
      'Hello <script>window.__NUXT__={};</script><style>.a{color:red}</style><template><span>secret</span></template><noscript>enable js</noscript><span style="display:none">hidden text</span>world!';

    const codec = serializeInlineNodes(Array.from(container.childNodes));
    expect(codec.text).toBe('Hello world!');
    expect(codec.plainText).toBe('Hello world!');
  });
});
