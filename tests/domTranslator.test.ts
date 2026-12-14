import { afterEach, describe, expect, it, vi } from 'vitest';
import { extractTranslatableBlocks } from '../src/content/domExtractor';
import { renderBlock, restoreBlock } from '../src/content/domRenderer';
import { PageTranslator } from '../src/content/pageTranslator';

describe('DOM extraction, bilingual/replace rendering, and restoration', () => {
  it('extracts atomic blocks, skips code/inputs, and handles nested lists inside <li>', () => {
    document.body.innerHTML = `
      <main>
        <h1>Software Engineer</h1>
        <p>The newest models can vibe-code a feature in minutes.</p>
        <pre><code>const x = 1;</code></pre>
        <input type="text" value="Ignore input" />
        <ul>
          <li>
            <strong>Vibe-code</strong> with frontier models
            <ul>
              <li>Fix a bug and extend an API</li>
            </ul>
          </li>
        </ul>
      </main>
    `;

    const seen = new WeakMap<Element, Set<number>>();
    const blocks = extractTranslatableBlocks(document, 'zh-CN', seen);

    expect(blocks.map((b) => b.codec.plainText)).toEqual([
      'Software Engineer',
      'The newest models can vibe-code a feature in minutes.',
      'Vibe-code with frontier models',
      'Fix a bug and extend an API',
    ]);
  });

  it('renders bilingual mode, switches to replace mode, and restores exact original DOM', () => {
    document.body.innerHTML = `
      <article>
        <h1 id="title">Software Engineer</h1>
        <p id="desc">Read <a href="https://example.com">the guide</a> carefully.</p>
      </article>
    `;

    const initialHtml = document.body.innerHTML;
    const seen = new WeakMap<Element, Set<number>>();
    const blocks = extractTranslatableBlocks(document, 'zh-CN', seen);
    expect(blocks).toHaveLength(2);

    blocks[0].translatedText = '软件工程师';
    blocks[1].translatedText = '请仔细阅读<t0>本指南</t0>。';

    // 1. Bilingual mode
    for (const b of blocks) {
      renderBlock(b, 'bilingual', 'inherit');
    }

    const h1 = document.getElementById('title')!;
    const p = document.getElementById('desc')!;

    expect(h1.querySelector('.wt-trans-inline')?.textContent).toBe('软件工程师');
    expect(h1.textContent).toContain('Software Engineer');

    const pTrans = p.querySelector('.wt-trans-block');
    expect(pTrans).not.toBeNull();
    expect(pTrans?.querySelector('a')?.getAttribute('href')).toBe('https://example.com');
    expect(p.textContent).toContain('Read the guide carefully.');

    // 2. Instant switch to replace mode
    for (const b of blocks) {
      renderBlock(b, 'replace', 'inherit');
    }

    expect(h1.textContent).toBe('软件工程师');
    expect(p.textContent).toBe('请仔细阅读本指南。');
    expect(p.querySelector('a')?.getAttribute('href')).toBe('https://example.com');
    expect(p.querySelector('.wt-trans-block')).toBeNull();

    // 3. Switch back to bilingual mode
    for (const b of blocks) {
      renderBlock(b, 'bilingual', 'border');
    }
    expect(h1.textContent).toContain('Software Engineer');
    expect(h1.textContent).toContain('软件工程师');

    // 4. Restore original DOM
    for (const b of blocks) {
      restoreBlock(b);
    }
    expect(document.body.innerHTML).toBe(initialHtml);
  });

  it('never extracts SSR script payloads, styles, templates, or hidden blocks from body', () => {
    document.body.innerHTML = `
      <div id="__nuxt">
        <h1>Explore remote jobs</h1>
        <p>Find freelance work online.</p>
      </div>
      <script>window.__NUXT__={};window.__NUXT__.config={public:{api:"test"}};</script>
      <script type="application/json" id="__NUXT_DATA__">[{"ShallowReactive":1},"test"]</script>
      <style>.hidden-css { display: block; }</style>
      <template><p>Template content should not be extracted</p></template>
      <noscript>Please enable JavaScript</noscript>
      <div style="display: none">Hidden modal text</div>
    `;

    const seen = new WeakMap<Element, Set<number>>();
    const blocks = extractTranslatableBlocks(document, 'zh-CN', seen);

    expect(blocks.map((b) => b.codec.plainText)).toEqual([
      'Explore remote jobs',
      'Find freelance work online.',
    ]);
  });

  it('descends into single-child styled links and flex icon buttons without cloning outer boxes', () => {
    document.body.innerHTML = `
      <main>
        <div id="join-wrap"><a class="btn-black" href="/join">Join</a></div>
        <button id="contact-btn" style="display: flex"><span>Contact us</span><svg viewBox="0 0 10 10"></svg></button>
        <button id="direct-icon-btn">Contact us <svg viewBox="0 0 10 10"></svg></button>
        <h1 id="short-h1">Software Engineer</h1>
        <h1 id="long-h1">Build modern web applications with responsive layouts and accessible design</h1>
        <span id="brand-name">AcmeCorp</span>
      </main>
    `;

    const seen = new WeakMap<Element, Set<number>>();
    const blocks = extractTranslatableBlocks(document, 'zh-CN', seen);

    expect(blocks[0].container.tagName).toBe('A');
    expect(blocks[1].container.tagName).toBe('SPAN');
    expect(blocks[2].container.id).toBe('direct-icon-btn');

    blocks[0].translatedText = '加入';
    blocks[1].translatedText = '联系我们';
    blocks[2].translatedText = '联系我们';
    blocks[3].translatedText = '软件工程师';
    blocks[4].translatedText = '构建具有响应式布局和无障碍设计的现代 Web 应用';
    blocks[5].translatedText = 'AcmeCorp';

    for (const b of blocks) {
      renderBlock(b, 'bilingual', 'inherit');
    }

    // Only ONE .btn-black element exists, and translation is inline inside <a>
    expect(document.querySelectorAll('.btn-black')).toHaveLength(1);
    expect(document.querySelector('.btn-black')?.textContent).toContain('加入');

    // Flex button kept <svg> as direct flex sibling after translated <span>
    const contactBtn = document.getElementById('contact-btn')!;
    expect(contactBtn.lastElementChild?.tagName.toLowerCase()).toBe('svg');
    expect(contactBtn.querySelector('span')?.textContent).toContain('联系我们');

    // Direct trailing icon button inserted .wt-trans-inline BEFORE trailing <svg>
    const directBtn = document.getElementById('direct-icon-btn')!;
    expect(directBtn.lastElementChild?.tagName.toLowerCase()).toBe('svg');
    expect(directBtn.querySelector('.wt-trans-inline')?.textContent).toBe('联系我们');

    // Short heading is inline; long heading (>32 chars) is block below
    expect(document.getElementById('short-h1')?.querySelector('.wt-trans-inline')).not.toBeNull();
    expect(document.getElementById('long-h1')?.querySelector('.wt-trans-block')).not.toBeNull();

    // Identical brand translation is suppressed (no duplicate span)
    const brand = document.getElementById('brand-name')!;
    expect(brand.querySelector('.wt-trans')).toBeNull();
    expect(brand.textContent).toBe('AcmeCorp');
  });

  it('skips header and nav containers when skipNavContainers is true', () => {
    document.body.innerHTML = `
      <header>
        <a href="/">Categories</a>
        <nav><a href="/sell">Become a Seller</a></nav>
      </header>
      <main><h1>Main Content</h1></main>
    `;

    const seenSkipped = new WeakMap<Element, Set<number>>();
    const skippedBlocks = extractTranslatableBlocks(document, 'zh-CN', seenSkipped, {
      skipNavContainers: true,
    });
    expect(skippedBlocks.map((b) => b.codec.plainText)).toEqual(['Main Content']);

    const seenAll = new WeakMap<Element, Set<number>>();
    const allBlocks = extractTranslatableBlocks(document, 'zh-CN', seenAll, {
      skipNavContainers: false,
    });
    expect(allBlocks.map((b) => b.codec.plainText)).toEqual([
      'Categories',
      'Become a Seller',
      'Main Content',
    ]);
  });
});

describe('PageTranslator dynamic dropdown detection', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('translates dropdown items when revealed via style or aria-expanded/aria-controls mutations', async () => {
    document.title = 'ExamplePortal';
    document.body.innerHTML = `
      <main>
        <button id="scope-btn" aria-expanded="false" aria-controls="teleported-menu">Jobs</button>
        <ul id="inline-dropdown" style="display: none">
          <li>Talent</li>
          <li>Projects</li>
        </ul>
      </main>
      <div id="teleported-menu" hidden>
        <div>Clients</div>
      </div>
    `;

    const translationsMap: Record<string, string> = {
      ExamplePortal: 'ExamplePortal',
      Jobs: '工作',
      Talent: '人才',
      Projects: '项目',
      Clients: '客户',
    };

    vi.stubGlobal('chrome', {
      runtime: {
        sendMessage: vi.fn(async (msg: { type: string; items?: string[] }) => {
          if (msg.type === 'TRANSLATE_BATCH') {
            return {
              ok: true,
              translations: (msg.items ?? []).map((t) => translationsMap[t] ?? t),
              cacheHits: 0,
            };
          }
          return { ok: true };
        }),
      },
    });

    const translator = new PageTranslator(document, {
      onStateChange: () => {},
      onErrorToast: () => {},
    });

    await translator.startTranslation();
    // Wait for initial batch debounce (80ms) + async sendMessage
    await new Promise((r) => setTimeout(r, 150));

    expect(document.getElementById('scope-btn')?.textContent).toContain('工作');
    expect(document.getElementById('inline-dropdown')?.textContent).not.toContain('人才');
    expect(document.getElementById('teleported-menu')?.textContent).not.toContain('客户');

    // Reveal inline dropdown via style mutation and teleported menu via hidden + aria-expanded
    const inlineDropdown = document.getElementById('inline-dropdown')!;
    inlineDropdown.style.display = 'block';

    const teleported = document.getElementById('teleported-menu')!;
    teleported.removeAttribute('hidden');
    document.getElementById('scope-btn')?.setAttribute('aria-expanded', 'true');

    // Wait for MutationObserver debounce (100ms) + batch debounce (80ms)
    await new Promise((r) => setTimeout(r, 260));

    expect(inlineDropdown.textContent).toContain('人才');
    expect(inlineDropdown.textContent).toContain('项目');
    expect(teleported.textContent).toContain('客户');

    translator.restore();
  });
});
