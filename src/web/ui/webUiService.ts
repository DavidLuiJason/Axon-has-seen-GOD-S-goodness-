import { Capacitor } from '@capacitor/core';
import { MockWebUiService } from './mockWebUiService.ts';
import { NativeWebUiService } from './nativeWebUiService.ts';
import { isAndroidBrowserPlatform } from '../axonBrowserPlugin.ts';
import type { WebUiService } from './webUiTypes.ts';

let service: WebUiService | null = null;
let injected: WebUiService | null = null;
let platformOverride: string | null = null;
let factory: (() => WebUiService) | null = null;

/** The phone build registers the real embedded browser here once (see installAndroidWebUi.ts). */
export function setWebUiServiceFactory(next: (() => WebUiService) | null): void {
  factory = next;
  service = null;
}

/**
 * The one place screens get the Web service.
 * Phone app: the embedded browser when it is registered (pages draw behind the AXON screens);
 * otherwise the older native browser screen on Android; browser preview and every other platform: the in-memory preview.
 * Screens never change; they call getWebUiService().
 */
export function getWebUiService(): WebUiService {
  if (injected) return injected;
  if (!service) {
    if (factory) service = factory();
    else {
      const platform = platformOverride ?? Capacitor.getPlatform();
      service = isAndroidBrowserPlatform(platform) ? new NativeWebUiService() : new MockWebUiService();
    }
  }
  return service;
}

/** Test hook: force a platform name ('android', 'web', 'ios') or null to use the real one. */
export function setWebUiPlatformForTesting(platform: string | null): void { platformOverride = platform; service = null; }
/** Test hook: use this service everywhere, or null to go back to platform selection. */
export function setWebUiServiceForTesting(next: WebUiService | null): void { injected = next; service = null; }
