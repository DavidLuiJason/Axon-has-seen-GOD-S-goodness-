import { Capacitor } from '@capacitor/core';
import AxonBrowser from '../axonBrowserPlugin';
import { EmbeddedWebUiService, type EmbeddedPlugin } from './embeddedWebService';
import { setWebUiServiceFactory } from './webUiService';

// On a phone the Web screens talk to the real embedded browser; everywhere else they keep the in-memory preview.
if (Capacitor.isNativePlatform()) {
  setWebUiServiceFactory(() => new EmbeddedWebUiService(AxonBrowser as unknown as EmbeddedPlugin, typeof window !== 'undefined' ? window.localStorage : null));
}
