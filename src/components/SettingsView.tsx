import { CATEGORY_OPTIONS } from '../constants';
import type { AppSettings } from '../settings';
import { InstallCard } from './InstallCard';
import type { Theme } from '../theme';
import type { Priority, Todo, User } from '../types';
import {
  IconDownload,
  IconKeyboard,
  IconLogout,
  IconMoon,
  IconSettings,
  IconSun,
  IconTrash,
} from './icons';

interface Props {
  user: User;
  theme: Theme;
  onThemeChange: (theme: Theme) => void;
  settings: AppSettings;
  onSettingsChange: (next: AppSettings) => void;
  todos: Todo[];
  onExport: () => void;
  onClearCompleted: () => void;
  onOpenShortcuts: () => void;
  onSignOut: () => void;
}

export function SettingsView({
  user,
  theme,
  onThemeChange,
  settings,
  onSettingsChange,
  todos,
  onExport,
  onClearCompleted,
  onOpenShortcuts,
  onSignOut,
}: Props) {
  const completed = todos.filter((todo) => todo.done).length;
  const categoryOptions = (CATEGORY_OPTIONS as readonly string[]).includes(settings.defaultCategory)
    ? [...CATEGORY_OPTIONS]
    : [settings.defaultCategory, ...CATEGORY_OPTIONS];

  function update<K extends keyof AppSettings>(key: K, value: AppSettings[K]) {
    onSettingsChange({ ...settings, [key]: value });
  }

  return (
    <section className="settings">
      <header className="settings-head">
        <div>
          <p className="eyebrow">
            <IconSettings /> Settings
          </p>
          <h1>Make it yours</h1>
          <p className="settings-sub">
            Preferences are stored in this browser and apply the moment you change them.
          </p>
        </div>
      </header>

      <div className="settings-grid">
        <article className="card settings-card">
          <header className="card-head">
            <div>
              <h2>Appearance</h2>
              <p>Pick the theme that suits your workspace.</p>
            </div>
          </header>

          <div className="theme-choice" role="radiogroup" aria-label="Theme">
            <button
              type="button"
              role="radio"
              aria-checked={theme === 'light'}
              className={`theme-option${theme === 'light' ? ' active' : ''}`}
              onClick={() => onThemeChange('light')}
            >
              <span className="theme-preview light" aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
              <span>
                <IconSun /> Light
              </span>
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={theme === 'dark'}
              className={`theme-option${theme === 'dark' ? ' active' : ''}`}
              onClick={() => onThemeChange('dark')}
            >
              <span className="theme-preview dark" aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
              <span>
                <IconMoon /> Dark
              </span>
            </button>
          </div>

          <label className="settings-row">
            <span className="settings-row-copy">
              <strong>Reduce motion</strong>
              <small>Turn off transitions and animated progress.</small>
            </span>
            <input
              type="checkbox"
              className="switch"
              checked={settings.reduceMotion}
              onChange={(event) => update('reduceMotion', event.target.checked)}
            />
          </label>
        </article>

        <article className="card settings-card">
          <header className="card-head">
            <div>
              <h2>New task defaults</h2>
              <p>Applied to quick add and the task dialog.</p>
            </div>
          </header>

          <label className="settings-row">
            <span className="settings-row-copy">
              <strong>Priority</strong>
              <small>Starting priority for a new task.</small>
            </span>
            <select
              value={settings.defaultPriority}
              onChange={(event) => update('defaultPriority', event.target.value as Priority)}
            >
              <option value="low">Low</option>
              <option value="normal">Normal</option>
              <option value="high">High</option>
            </select>
          </label>

          <label className="settings-row">
            <span className="settings-row-copy">
              <strong>Category</strong>
              <small>Starting category for a new task.</small>
            </span>
            <select
              value={settings.defaultCategory}
              onChange={(event) => update('defaultCategory', event.target.value)}
            >
              {categoryOptions.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </label>
        </article>

        <article className="card settings-card">
          <header className="card-head">
            <div>
              <h2>Focus & planning</h2>
              <p>How sessions and the calendar behave.</p>
            </div>
          </header>

          <label className="settings-row">
            <span className="settings-row-copy">
              <strong>Focus session</strong>
              <small>Length of one deep-work block.</small>
            </span>
            <span className="settings-number">
              <input
                type="number"
                min={5}
                max={120}
                step={5}
                value={settings.focusMinutes}
                onChange={(event) => update('focusMinutes', Number(event.target.value))}
                aria-label="Focus session minutes"
              />
              <span>min</span>
            </span>
          </label>

          <label className="settings-row">
            <span className="settings-row-copy">
              <strong>Week starts on Monday</strong>
              <small>Used by the calendar grid.</small>
            </span>
            <input
              type="checkbox"
              className="switch"
              checked={settings.weekStartsMonday}
              onChange={(event) => update('weekStartsMonday', event.target.checked)}
            />
          </label>

          <button type="button" className="settings-action" onClick={onOpenShortcuts}>
            <IconKeyboard />
            <span>
              <strong>Keyboard shortcuts</strong>
              <small>See every shortcut in one place.</small>
            </span>
          </button>
        </article>

        <article className="card settings-card">
          <header className="card-head">
            <div>
              <h2>Data</h2>
              <p>Your tasks live in your workspace, not this browser.</p>
            </div>
          </header>

          <button type="button" className="settings-action" onClick={onExport}>
            <IconDownload />
            <span>
              <strong>Export tasks</strong>
              <small>Download a JSON snapshot of this workspace.</small>
            </span>
          </button>

          <button
            type="button"
            className="settings-action"
            onClick={onClearCompleted}
            disabled={completed === 0}
          >
            <IconTrash />
            <span>
              <strong>Clear completed</strong>
              <small>
                {completed === 0
                  ? 'No completed tasks to remove.'
                  : `Permanently remove ${completed} completed task${completed === 1 ? '' : 's'}.`}
              </small>
            </span>
          </button>
        </article>

        <InstallCard />

        <article className="card settings-card account-card">
          <header className="card-head">
            <div>
              <h2>Account</h2>
              <p>Signed in to this workspace.</p>
            </div>
          </header>

          <div className="settings-account">
            <span className="avatar" aria-hidden="true">
              {user.email.slice(0, 2).toUpperCase()}
            </span>
            <div>
              <strong>{user.email}</strong>
              <small>
                Member since{' '}
                {new Date(user.createdAt).toLocaleDateString(undefined, {
                  month: 'long',
                  year: 'numeric',
                })}
              </small>
            </div>
          </div>

          <button type="button" className="settings-action" onClick={onSignOut}>
            <IconLogout />
            <span>
              <strong>Sign out</strong>
              <small>End this session on this device.</small>
            </span>
          </button>
        </article>
      </div>
    </section>
  );
}
