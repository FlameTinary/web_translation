import type {
  BilingualStyle,
  ExtensionSettings,
  ProviderPreset,
  TargetLang,
  TranslationEngine,
} from './types';

export const ENGINE_META: Array<{
  id: TranslationEngine;
  name: string;
  shortName: string;
  description: string;
}> = [
  {
    id: 'microsoft',
    name: '微软翻译',
    shortName: '微软',
    description: '默认免 Key 开箱即用，国内直连速度快',
  },
  {
    id: 'google',
    name: '谷歌翻译',
    shortName: '谷歌',
    description: '免 Key 公开接口，支持自定义代理与官方 Key',
  },
  {
    id: 'ai',
    name: 'AI 翻译',
    shortName: 'AI',
    description: '接入 DeepSeek / OpenAI 兼容大模型，语义更自然',
  },
];

export const DEFAULT_SYSTEM_PROMPT = `You are a professional web page translator.
Translate the provided web UI texts, headings, paragraphs, and labels accurately and naturally into the requested target language.
Rules:
1. Preserve all inline placeholder tags such as <t0>, </t0>, <t1>, </t1>, <x0/>, <x1/> strictly in their proper semantic positions without renaming, removing, or adding tag indices.
2. Keep brand names, product names, proper technical terms (e.g., API, Python, React, GitHub), code identifiers, and URLs untouched unless they are standard localized UI phrases.
3. Match the conciseness and tone of the original web element (short UI labels stay concise; paragraphs read fluently).
4. Return ONLY a valid JSON object mapping each string index key ("0", "1", ...) to its translated string. Do not wrap in markdown or add extra commentary.`;

export const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: 'deepseek',
    name: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
    hint: '官方接口，性价比高',
  },
  {
    id: 'openai',
    name: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    hint: 'GPT-4o mini / GPT-4.1',
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'deepseek/deepseek-chat',
    hint: '聚合多家主流模型',
  },
  {
    id: 'siliconflow',
    name: '硅基流动',
    baseUrl: 'https://api.siliconflow.cn/v1',
    defaultModel: 'deepseek-ai/DeepSeek-V3',
    hint: '国内高速 DeepSeek / Qwen',
  },
  {
    id: 'moonshot',
    name: 'Moonshot (Kimi)',
    baseUrl: 'https://api.moonshot.cn/v1',
    defaultModel: 'moonshot-v1-8k',
    hint: '月之暗面 API',
  },
  {
    id: 'ollama',
    name: 'Ollama (本地)',
    baseUrl: 'http://localhost:11434/v1',
    defaultModel: 'qwen2.5:7b',
    hint: '本地部署无需 Key',
  },
  {
    id: 'custom',
    name: '自定义 OpenAI 兼容',
    baseUrl: '',
    defaultModel: '',
    hint: '任意兼容 /chat/completions 的接口',
  },
];

export const TARGET_LANGUAGES: Array<{ code: TargetLang; label: string; englishName: string }> = [
  { code: 'zh-CN', label: '简体中文', englishName: 'Simplified Chinese' },
  { code: 'zh-TW', label: '繁體中文', englishName: 'Traditional Chinese' },
  { code: 'en', label: 'English', englishName: 'English' },
  { code: 'ja', label: '日本語', englishName: 'Japanese' },
  { code: 'ko', label: '한국어', englishName: 'Korean' },
  { code: 'fr', label: 'Français', englishName: 'French' },
  { code: 'de', label: 'Deutsch', englishName: 'German' },
  { code: 'es', label: 'Español', englishName: 'Spanish' },
  { code: 'ru', label: 'Русский', englishName: 'Russian' },
];

export const BILINGUAL_STYLE_OPTIONS: Array<{
  value: BilingualStyle;
  label: string;
  description: string;
}> = [
  {
    value: 'inherit',
    label: '继承原样式',
    description: '与网页原本字体、颜色保持一致，视觉最自然',
  },
  {
    value: 'muted',
    label: '柔和弱化色',
    description: '略微降低译文透明度，主次分明易扫读',
  },
  {
    value: 'border',
    label: '左侧强调竖线',
    description: '段落左侧带主题色细线，行内带底部细线',
  },
  {
    value: 'underline',
    label: '虚线下划线',
    description: '译文下方展示细虚线，方便快速区分原文与译文',
  },
];

export const DEFAULT_SETTINGS: ExtensionSettings = {
  engine: 'microsoft',
  microsoftConfig: {
    customEndpoint: '',
    apiKey: '',
    region: '',
  },
  googleConfig: {
    customEndpoint: '',
    apiKey: '',
  },
  profiles: [
    {
      id: 'deepseek-default',
      name: 'DeepSeek',
      baseUrl: 'https://api.deepseek.com/v1',
      apiKey: '',
      model: 'deepseek-chat',
    },
  ],
  activeProfileId: 'deepseek-default',
  defaultMode: 'bilingual',
  targetLang: 'zh-CN',
  bilingualStyle: 'inherit',
  translateHeaderNav: false,
  floatingBall: {
    enabled: true,
    topPercent: 45,
  },
  advanced: {
    customPrompt: DEFAULT_SYSTEM_PROMPT,
    concurrency: 3,
    batchSize: 12,
    temperature: 0.2,
    cacheEnabled: true,
  },
  siteRules: {},
};

export function getTargetLanguageEnglishName(code: TargetLang): string {
  return TARGET_LANGUAGES.find((lang) => lang.code === code)?.englishName ?? 'Simplified Chinese';
}

export function toMicrosoftLang(code: TargetLang): string {
  if (code === 'zh-CN') return 'zh-Hans';
  if (code === 'zh-TW') return 'zh-Hant';
  return code;
}

export function toGoogleLang(code: TargetLang): string {
  return code;
}
