import { DEFAULT_CATEGORY } from './constants';
import type { Priority } from './types';

export interface AppSettings {
  /** Preselected priority in the quick-add form and the new-task dialog. */
  defaultPriority: Priority;
  /** Preselected category for new tasks. */
  defaultCategory: string;
  /** Length of one focus session, in minutes. */
  focusMinutes: number;
  /** Start the week on Monday in the calendar. */
  weekStartsMonday: boolean;
  /** Respect the system "reduce motion" preference in addition to the OS setting. */
  reduceMotion: boolean;
}

const STORAGE_KEY = 'mytodo.settings';

export const DEFAULT_SETTINGS: AppSettings = {
  defaultPriority: 'normal',
  defaultCategory: DEFAULT_CATEGORY,
  focusMinutes: 25,
  weekStartsMonday: true,
  reduceMotion: false,
};

export function loadSettings(): AppSettings {
  if (typeof window === 'undefined') return DEFAULT_SETTINGS;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    return normalizeSettings(parsed);
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function normalizeSettings(input: Partial<AppSettings>): AppSettings {
  const priority: Priority =
    input.defaultPriority === 'low' || input.defaultPriority === 'high'
      ? input.defaultPriority
      : 'normal';
  const minutes = Number(input.focusMinutes);
  return {
    defaultPriority: priority,
    defaultCategory:
      typeof input.defaultCategory === 'string' && input.defaultCategory.trim()
        ? input.defaultCategory
        : DEFAULT_CATEGORY,
    focusMinutes: Number.isFinite(minutes) ? Math.min(120, Math.max(5, Math.round(minutes))) : 25,
    weekStartsMonday: input.weekStartsMonday !== false,
    reduceMotion: input.reduceMotion === true,
  };
}

export function saveSettings(settings: AppSettings): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Storage can be unavailable; settings still apply for this session.
  }
}
