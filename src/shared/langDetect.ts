import type { TargetLang } from './types';

const TAG_TOKEN_RE = /<\/?t\d+>|<x\d+\s*\/>/g;
const URL_ONLY_RE = /^(https?:\/\/|mailto:|tel:|www\.)\S+$/i;
const EMAIL_ONLY_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const VERSION_ONLY_RE = /^v?\d+(?:\.\d+){1,4}(?:-[\w.]+)?$/i;

const HAN_RE = /\p{Script=Han}/gu;
const KANA_RE = /[\p{Script=Hiragana}\p{Script=Katakana}]/gu;
const HANGUL_RE = /\p{Script=Hangul}/gu;
const CYRILLIC_RE = /\p{Script=Cyrillic}/gu;
const LETTER_RE = /\p{Letter}/gu;
const NON_ASCII_LETTER_RE = /[^\x00-\x7F]/;

const ENGLISH_COMMON_WORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'that',
  'this',
  'you',
  'are',
  'from',
  'have',
  'your',
  'will',
  'can',
  'not',
  'all',
  'but',
  'what',
  'about',
  'more',
  'when',
  'how',
  'use',
  'into',
  'our',
  'they',
]);

export function stripInlineTags(text: string): string {
  return text.replace(TAG_TOKEN_RE, ' ');
}

export function shouldSkipText(rawText: string, targetLang: TargetLang): boolean {
  const cleaned = stripInlineTags(rawText).replace(/\s+/g, ' ').trim();
  if (!cleaned) return true;

  // Allow single Han/Kana/Hangul character if target is non-CJK
  const letters = cleaned.match(LETTER_RE) ?? [];
  if (letters.length === 0) {
    // Pure numbers, prices ($150+), symbols, punctuation
    return true;
  }

  // Skip standalone 2-letter all-caps codes (e.g., EN, US, AI, UI)
  if (/^[A-Z]{2}$/.test(cleaned)) {
    return true;
  }

  if (cleaned.length < 2) {
    const isCjkChar = HAN_RE.test(cleaned) || KANA_RE.test(cleaned) || HANGUL_RE.test(cleaned);
    HAN_RE.lastIndex = 0;
    KANA_RE.lastIndex = 0;
    HANGUL_RE.lastIndex = 0;
    if (!isCjkChar || targetLang === 'zh-CN' || targetLang === 'zh-TW' || targetLang === 'ja' || targetLang === 'ko') {
      return true;
    }
  }

  if (URL_ONLY_RE.test(cleaned) || EMAIL_ONLY_RE.test(cleaned) || VERSION_ONLY_RE.test(cleaned)) {
    return true;
  }

  const totalLetters = letters.length;
  const hanCount = (cleaned.match(HAN_RE) ?? []).length;
  const kanaCount = (cleaned.match(KANA_RE) ?? []).length;
  const hangulCount = (cleaned.match(HANGUL_RE) ?? []).length;
  const cyrillicCount = (cleaned.match(CYRILLIC_RE) ?? []).length;

  if (targetLang === 'zh-CN' || targetLang === 'zh-TW') {
    if (kanaCount === 0 && hanCount >= 2 && hanCount / totalLetters >= 0.35) {
      return true;
    }
  } else if (targetLang === 'ja') {
    if (kanaCount >= 2 && (kanaCount + hanCount) / totalLetters >= 0.4) {
      return true;
    }
  } else if (targetLang === 'ko') {
    if (hangulCount >= 2 && hangulCount / totalLetters >= 0.35) {
      return true;
    }
  } else if (targetLang === 'ru') {
    if (cyrillicCount >= 2 && cyrillicCount / totalLetters >= 0.4) {
      return true;
    }
  } else if (targetLang === 'en') {
    // Only skip if purely ASCII letters and clearly English prose (>= 5 words with stopword hits)
    if (!NON_ASCII_LETTER_RE.test(cleaned)) {
      const words = cleaned.toLowerCase().match(/[a-z]+/g) ?? [];
      if (words.length >= 5) {
        const hits = words.filter((w) => ENGLISH_COMMON_WORDS.has(w)).length;
        if (hits >= 2 || hits / words.length >= 0.25) {
          return true;
        }
      }
    }
  }

  return false;
}
