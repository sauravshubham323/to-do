import { useSyncExternalStore } from 'react';

type Platform = 'android' | 'ios' | 'desktop';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export interface InstallState {
  installed: boolean;
  canPrompt: boolean;
  platform: Platform;
}

let deferredPrompt: BeforeInstallPromptEvent | null = null;
let installed = detectInstalled();
const listeners = new Set<() => void>();

const platform: Platform = detectPlatform();
let snapshot: InstallState = buildSnapshot();

function detectInstalled() {
  if (typeof window === 'undefined') return false;
  const standalone = window.matchMedia?.('(display-mode: standalone)').matches ?? false;
  const iosStandalone = (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
  return standalone || iosStandalone;
}

function detectPlatform(): Platform {
  if (typeof navigator === 'undefined') return 'desktop';
  const ua = navigator.userAgent;
  if (/android/i.test(ua)) return 'android';
  if (/iphone|ipad|ipod/i.test(ua)) return 'ios';
  if (/macintosh/i.test(ua) && navigator.maxTouchPoints > 1) return 'ios';
  return 'desktop';
}

function buildSnapshot(): InstallState {
  return { installed, canPrompt: deferredPrompt !== null, platform };
}

function publish() {
  snapshot = buildSnapshot();
  listeners.forEach((listener) => listener());
}

export function initInstall() {
  if (typeof window === 'undefined') return;

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredPrompt = event as BeforeInstallPromptEvent;
    publish();
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    installed = true;
    publish();
  });

  const media = window.matchMedia?.('(display-mode: standalone)');
  media?.addEventListener?.('change', (event) => {
    installed = event.matches;
    publish();
  });
}

export async function promptInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  const prompt = deferredPrompt;
  if (!prompt) return 'unavailable';
  await prompt.prompt();
  const choice = await prompt.userChoice;
  if (choice.outcome === 'accepted') {
    deferredPrompt = null;
    installed = true;
    publish();
  }
  return choice.outcome;
}

export function useInstallState(): InstallState {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => snapshot,
    () => snapshot,
  );
}
