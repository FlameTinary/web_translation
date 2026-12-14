import { describe, expect, it } from 'vitest';
import { shouldSkipText } from '../src/shared/langDetect';

describe('shouldSkipText', () => {
  it('skips empty strings, pure numbers, URLs, emails, version numbers, and 2-letter uppercase codes', () => {
    expect(shouldSkipText('   ', 'zh-CN')).toBe(true);
    expect(shouldSkipText('12345', 'zh-CN')).toBe(true);
    expect(shouldSkipText('$150+', 'zh-CN')).toBe(true);
    expect(shouldSkipText('https://api.deepseek.com/v1', 'zh-CN')).toBe(true);
    expect(shouldSkipText('hello@example.com', 'zh-CN')).toBe(true);
    expect(shouldSkipText('v1.2.3', 'zh-CN')).toBe(true);
    expect(shouldSkipText('EN', 'zh-CN')).toBe(true);
    expect(shouldSkipText('US', 'zh-CN')).toBe(true);
    expect(shouldSkipText('AI', 'zh-CN')).toBe(true);
  });

  it('keeps translatable English text including price with unit words and short labels', () => {
    expect(shouldSkipText('$150+ / hour', 'zh-CN')).toBe(false);
    expect(shouldSkipText('Software Engineer', 'zh-CN')).toBe(false);
    expect(shouldSkipText('Apply now', 'zh-CN')).toBe(false);
    expect(shouldSkipText('Jobs', 'zh-CN')).toBe(false);
    expect(shouldSkipText('Sign in', 'zh-CN')).toBe(false);
  });

  it('skips text already written in Simplified Chinese when target is zh-CN', () => {
    expect(shouldSkipText('软件工程师', 'zh-CN')).toBe(true);
    expect(shouldSkipText('使用 DeepSeek 翻译网页内容', 'zh-CN')).toBe(true);
  });

  it('does not skip Japanese text with Kanji when target is zh-CN', () => {
    expect(shouldSkipText('東京の天気はとても良いです', 'zh-CN')).toBe(false);
  });

  it('does not skip French or German prose when target is English', () => {
    expect(shouldSkipText('Bonjour le monde, comment allez-vous ?', 'en')).toBe(false);
    expect(shouldSkipText('Guten Morgen, willkommen auf unserer Webseite.', 'en')).toBe(false);
    expect(
      shouldSkipText('This is an example sentence that should be recognized as English.', 'en')
    ).toBe(true);
  });
});
