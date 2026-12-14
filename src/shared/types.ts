export type TranslationMode = 'bilingual' | 'replace';

export type TranslationEngine = 'microsoft' | 'google' | 'ai';

export type BilingualStyle = 'inherit' | 'muted' | 'border' | 'underline';

export interface MicrosoftServiceConfig {
  customEndpoint: string;
  apiKey: string;
  region: string;
}

export interface GoogleServiceConfig {
  customEndpoint: string;
  apiKey: string;
}

export type TargetLang =
  | 'zh-CN'
  | 'zh-TW'
  | 'en'
  | 'ja'
  | 'ko'
  | 'fr'
  | 'de'
  | 'es'
  | 'ru';

export type PageStatus = 'idle' | 'translating' | 'translated' | 'error';

export interface ApiProfile {
  id: string;
  name: string;
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface SiteRule {
  autoTranslate?: boolean;
  neverTranslate?: boolean;
  hideFloatingBall?: boolean;
}

export interface AdvancedSettings {
  customPrompt: string;
  concurrency: number;
  batchSize: number;
  temperature: number;
  cacheEnabled: boolean;
}

export interface FloatingBallSettings {
  enabled: boolean;
  topPercent: number;
}

export interface ExtensionSettings {
  engine: TranslationEngine;
  microsoftConfig: MicrosoftServiceConfig;
  googleConfig: GoogleServiceConfig;
  profiles: ApiProfile[];
  activeProfileId: string;
  defaultMode: TranslationMode;
  targetLang: TargetLang;
  bilingualStyle: BilingualStyle;
  translateHeaderNav: boolean;
  floatingBall: FloatingBallSettings;
  advanced: AdvancedSettings;
  siteRules: Record<string, SiteRule>;
}

export interface ProviderPreset {
  id: string;
  name: string;
  baseUrl: string;
  defaultModel: string;
  hint?: string;
}

export interface PageStateSnapshot {
  status: PageStatus;
  engine: TranslationEngine;
  mode: TranslationMode;
  translatedCount: number;
  totalCount: number;
  errorMessage?: string;
  hostname: string;
}

export interface TranslateBatchRequest {
  type: 'TRANSLATE_BATCH';
  items: string[];
  targetLang: TargetLang;
  requestId: string;
}

export interface TranslateBatchResponse {
  ok: true;
  translations: string[];
  cacheHits: number;
}

export interface ErrorResponse {
  ok: false;
  code?: 'NO_API_KEY' | 'INVALID_CONFIG' | 'AUTH_ERROR' | 'RATE_LIMIT' | 'NETWORK_ERROR' | 'API_ERROR';
  error: string;
  failedEngine?: TranslationEngine;
}

export interface TestConnectionRequest {
  type: 'TEST_CONNECTION';
  baseUrl: string;
  apiKey: string;
  model: string;
}

export type TestEngineConnectionRequest =
  | {
      type: 'TEST_ENGINE_CONNECTION';
      engine: 'microsoft';
      microsoftConfig: MicrosoftServiceConfig;
    }
  | {
      type: 'TEST_ENGINE_CONNECTION';
      engine: 'google';
      googleConfig: GoogleServiceConfig;
    };

export interface TestConnectionResponse {
  ok: boolean;
  latencyMs?: number;
  sample?: string;
  error?: string;
}

export interface CacheStatsResponse {
  ok: true;
  count: number;
}

export type RuntimeMessage =
  | TranslateBatchRequest
  | TestConnectionRequest
  | TestEngineConnectionRequest
  | { type: 'GET_CACHE_STATS' }
  | { type: 'CLEAR_CACHE' }
  | { type: 'OPEN_OPTIONS' }
  | { type: 'GET_PAGE_STATE' }
  | { type: 'TOGGLE_TRANSLATE' }
  | { type: 'SET_MODE'; mode: TranslationMode }
  | { type: 'SET_ENGINE'; engine: TranslationEngine }
  | { type: 'SET_TARGET_LANG'; targetLang: TargetLang }
  | { type: 'SETTINGS_UPDATED' };
