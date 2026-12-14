import {
  getSettings,
  onSettingsChanged,
  updateSettings,
  updateSiteRule,
} from '../shared/storage';
import type { ExtensionSettings, RuntimeMessage } from '../shared/types';
import { FloatingBallUI } from './floatingBall';
import { PageTranslator } from './pageTranslator';

function initContentScript(): void {
  if ((window as unknown as { __WT_INITIALIZED__?: boolean }).__WT_INITIALIZED__) {
    return;
  }
  (window as unknown as { __WT_INITIALIZED__?: boolean }).__WT_INITIALIZED__ = true;

  const hostname = window.location.hostname;
  let currentSettings: ExtensionSettings | null = null;

  const floatingBall = new FloatingBallUI(document, {
    onToggleTranslate: () => {
      void pageTranslator.toggle();
    },
    onSelectMode: (mode) => {
      pageTranslator.switchMode(mode);
      void updateSettings((s) => ({ ...s, defaultMode: mode }));
    },
    onSelectEngine: (engine) => {
      pageTranslator.setEngine(engine);
      void updateSettings((s) => ({ ...s, engine }));
    },
    onSwitchToMicrosoft: () => {
      pageTranslator.setEngine('microsoft');
      void updateSettings((s) => ({ ...s, engine: 'microsoft' }));
    },
    onHideOnSite: () => {
      floatingBall.setVisible(false);
      if (hostname) {
        void updateSiteRule(hostname, { hideFloatingBall: true });
      }
    },
    onOpenSettings: () => {
      void chrome.runtime.sendMessage({ type: 'OPEN_OPTIONS' } satisfies RuntimeMessage);
    },
    onPositionCommit: (topPercent) => {
      void updateSettings((s) => ({
        ...s,
        floatingBall: { ...s.floatingBall, topPercent },
      }));
    },
  });

  const pageTranslator = new PageTranslator(document, {
    onStateChange: (snapshot) => {
      floatingBall.updateState(snapshot);
    },
    onErrorToast: (message, opts) => {
      floatingBall.showToast(message, {
        showSettingsAction: opts.isNoApiKey,
        showSwitchMicrosoft: Boolean(opts.failedEngine && opts.failedEngine !== 'microsoft'),
      });
    },
  });

  const applySettings = (settings: ExtensionSettings, isInitial = false) => {
    currentSettings = settings;
    const rule = hostname ? settings.siteRules[hostname] : undefined;
    const shouldShowBall = settings.floatingBall.enabled && !rule?.hideFloatingBall;

    if (isInitial) {
      floatingBall.mount(settings.floatingBall.topPercent, shouldShowBall);
    } else {
      floatingBall.setVisible(shouldShowBall);
      floatingBall.setTopPercent(settings.floatingBall.topPercent);
    }

    pageTranslator.configure({
      engine: settings.engine,
      profileKey: settings.activeProfileId,
      mode: isInitial ? settings.defaultMode : pageTranslator.getState().mode,
      targetLang: settings.targetLang,
      bilingualStyle: settings.bilingualStyle,
      translateHeaderNav: settings.translateHeaderNav,
      batchSize: settings.advanced.batchSize,
      concurrency: settings.advanced.concurrency,
    });

    floatingBall.updateState(pageTranslator.getState());

    if (isInitial && rule?.autoTranslate && !rule.neverTranslate) {
      void pageTranslator.startTranslation();
    }
  };

  void getSettings().then((settings) => {
    applySettings(settings, true);
  });

  onSettingsChanged((nextSettings) => {
    const prevMode = currentSettings?.defaultMode;
    applySettings(nextSettings, false);
    if (prevMode && prevMode !== nextSettings.defaultMode) {
      pageTranslator.switchMode(nextSettings.defaultMode);
    }
  });

  chrome.runtime.onMessage.addListener(
    (message: RuntimeMessage, _sender, sendResponse: (response: unknown) => void) => {
      if (!message || typeof message !== 'object') return false;

      switch (message.type) {
        case 'GET_PAGE_STATE': {
          sendResponse(pageTranslator.getState());
          return false;
        }
        case 'TOGGLE_TRANSLATE': {
          void pageTranslator.toggle().then(() => sendResponse(pageTranslator.getState()));
          return true;
        }
        case 'SET_MODE': {
          pageTranslator.switchMode(message.mode);
          sendResponse(pageTranslator.getState());
          return false;
        }
        case 'SET_ENGINE': {
          pageTranslator.setEngine(message.engine);
          sendResponse(pageTranslator.getState());
          return false;
        }
        case 'SET_TARGET_LANG': {
          if (currentSettings) {
            pageTranslator.configure({
              engine: currentSettings.engine,
              profileKey: currentSettings.activeProfileId,
              mode: pageTranslator.getState().mode,
              targetLang: message.targetLang,
              bilingualStyle: currentSettings.bilingualStyle,
              translateHeaderNav: currentSettings.translateHeaderNav,
              batchSize: currentSettings.advanced.batchSize,
              concurrency: currentSettings.advanced.concurrency,
            });
          }
          sendResponse(pageTranslator.getState());
          return false;
        }
        case 'SETTINGS_UPDATED': {
          void getSettings().then((s) => {
            applySettings(s, false);
            sendResponse({ ok: true });
          });
          return true;
        }
        default:
          return false;
      }
    }
  );
}

initContentScript();
