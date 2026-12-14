import type { Theme } from '../theme';
import type { Todo, User } from '../types';
import { NotificationCenter } from './NotificationCenter';
import {
  IconKeyboard,
  IconMenu,
  IconMoon,
  IconPlus,
  IconSearch,
  IconSun,
  IconX,
} from './icons';

interface Props {
  user: User;
  title: string;
  subtitle: string;
  search: string;
  onSearch: (value: string) => void;
  theme: Theme;
  onToggleTheme: () => void;
  todos: Todo[];
  onOpenTask: (id: string) => void;
  onNewTask: () => void;
  onOpenSidebar: () => void;
  onOpenShortcuts: () => void;
}

function initials(email: string): string {
  const name = email.split('@')[0] ?? '';
  const parts = name.split(/[._-]+/).filter(Boolean);
  const letters = parts.length > 1 ? parts[0][0] + parts[1][0] : name.slice(0, 2);
  return letters.toUpperCase() || 'ME';
}

export function Topbar({
  user,
  title,
  subtitle,
  search,
  onSearch,
  theme,
  onToggleTheme,
  todos,
  onOpenTask,
  onNewTask,
  onOpenSidebar,
  onOpenShortcuts,
}: Props) {
  return (
    <header className="topbar">
      <button
        type="button"
        className="icon-btn menu-btn"
        aria-label="Open navigation"
        onClick={onOpenSidebar}
      >
        <IconMenu />
      </button>

      <div className="topbar-title">
        <h1>{title}</h1>
        <p>{subtitle}</p>
      </div>

      <div className="topbar-actions">
        <label className="search">
          <IconSearch />
          <input
            id="global-search"
            type="search"
            value={search}
            onChange={(event) => onSearch(event.target.value)}
            placeholder="Search tasks, categories…"
            aria-label="Search tasks"
          />
          {search ? (
            <button
              type="button"
              className="search-clear"
              aria-label="Clear search"
              onClick={() => onSearch('')}
            >
              <IconX />
            </button>
          ) : (
            <span className="search-hint" aria-hidden="true">
              <kbd>⌘K</kbd>
            </span>
          )}
        </label>

        <button
          type="button"
          className="btn-primary topbar-new"
          onClick={onNewTask}
          aria-label="New task"
        >
          <IconPlus />
          <span>New task</span>
        </button>

        <NotificationCenter todos={todos} onOpenTask={onOpenTask} />

        <button
          type="button"
          className="icon-btn topbar-icon"
          onClick={onOpenShortcuts}
          aria-label="Keyboard shortcuts"
          title="Keyboard shortcuts (?)"
        >
          <IconKeyboard />
        </button>

        <button
          type="button"
          className="icon-btn topbar-icon"
          onClick={onToggleTheme}
          aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
        >
          {theme === 'dark' ? <IconSun /> : <IconMoon />}
        </button>

        <div className="avatar" title={user.email} aria-label={`Signed in as ${user.email}`}>
          {initials(user.email)}
        </div>
      </div>
    </header>
  );
}
