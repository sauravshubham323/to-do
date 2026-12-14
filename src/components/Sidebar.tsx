import { useState, type FormEvent } from 'react';
import type { TaskScope, Team, User, View } from '../types';
import {
  IconBoard,
  IconCalendar,
  IconCheck,
  IconCheckCircle,
  IconClock,
  IconDashboard,
  IconFocus,
  IconList,
  IconLogout,
  IconPlus,
  IconSettings,
  IconStar,
  IconUsers,
  IconX,
} from './icons';

interface Props {
  user: User;
  teams: Team[];
  activeTeamId: string | null;
  view: View;
  scope: TaskScope;
  counts: {
    pending: number;
    today: number;
    upcoming: number;
    completed: number;
    important: number;
  };
  categories: Array<{ name: string; count: number }>;
  activeCategory: string;
  onNavigate: (view: View, scope?: TaskScope) => void;
  onCategory: (category: string) => void;
  onSelectTeam: (teamId: string | null) => void;
  onCreateTeam: (name: string) => Promise<boolean>;
  onSignOut: () => void;
  onClose: () => void;
}

type IconType = typeof IconDashboard;

const PRIMARY: Array<{
  key: string;
  label: string;
  icon: IconType;
  view: View;
  scope?: TaskScope;
  count?: 'pending' | 'today' | 'upcoming' | 'completed' | 'important';
  tone?: 'alert';
}> = [
  { key: 'dashboard', label: 'Dashboard', icon: IconDashboard, view: 'overview' },
  { key: 'tasks', label: 'My Tasks', icon: IconList, view: 'tasks', scope: 'all', count: 'pending' },
  { key: 'today', label: 'Today', icon: IconClock, view: 'tasks', scope: 'today', count: 'today' },
  {
    key: 'upcoming',
    label: 'Upcoming',
    icon: IconCalendar,
    view: 'tasks',
    scope: 'upcoming',
    count: 'upcoming',
  },
  {
    key: 'completed',
    label: 'Completed',
    icon: IconCheckCircle,
    view: 'tasks',
    scope: 'completed',
    count: 'completed',
  },
  {
    key: 'important',
    label: 'Important',
    icon: IconStar,
    view: 'tasks',
    scope: 'important',
    count: 'important',
  },
];

const WORKSPACE: Array<{ key: string; label: string; icon: IconType; view: View }> = [
  { key: 'board', label: 'Board', icon: IconBoard, view: 'board' },
  { key: 'calendar', label: 'Calendar', icon: IconCalendar, view: 'calendar' },
  { key: 'focus', label: 'Focus', icon: IconFocus, view: 'focus' },
  { key: 'settings', label: 'Settings', icon: IconSettings, view: 'settings' },
];

function initials(email: string): string {
  const name = email.split('@')[0] ?? '';
  const parts = name.split(/[._-]+/).filter(Boolean);
  const letters = parts.length > 1 ? parts[0][0] + parts[1][0] : name.slice(0, 2);
  return letters.toUpperCase() || 'ME';
}

export function Sidebar({
  user,
  teams,
  activeTeamId,
  view,
  scope,
  counts,
  categories,
  activeCategory,
  onNavigate,
  onCategory,
  onSelectTeam,
  onCreateTeam,
  onSignOut,
  onClose,
}: Props) {
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = name.trim();
    if (!value || busy) return;

    setBusy(true);
    const ok = await onCreateTeam(value);
    setBusy(false);
    if (ok) {
      setName('');
      setCreating(false);
      onClose();
    }
  }

  function go(nextView: View, nextScope?: TaskScope) {
    onNavigate(nextView, nextScope);
    onClose();
  }

  return (
    <aside className="sidebar">
      <div className="brand">
        <span className="brand-mark" aria-hidden="true">
          <IconCheck />
        </span>
        <span className="brand-name">
          My To-Do<span>.</span>
        </span>
        <button
          type="button"
          className="icon-btn sidebar-close"
          aria-label="Close navigation"
          onClick={onClose}
        >
          <IconX />
        </button>
      </div>

      <div className="side-scroll">
        <nav className="side-nav" aria-label="Main navigation">
          <p className="side-label">Menu</p>
          {PRIMARY.map(({ key, label, icon: Icon, view: itemView, scope: itemScope, count }) => {
            const active =
              view === itemView && (itemScope === undefined || scope === itemScope);
            const badge = count ? counts[count] : 0;
            return (
              <button
                key={key}
                type="button"
                className={`side-item${active ? ' active' : ''}`}
                aria-current={active ? 'page' : undefined}
                onClick={() => go(itemView, itemScope)}
              >
                <span className="side-icon" aria-hidden="true">
                  <Icon />
                </span>
                <span className="side-name">{label}</span>
                {badge > 0 && (
                  <span className={`side-count${key === 'today' ? ' alert' : ''}`}>
                    {badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <nav className="side-nav" aria-label="Workspace views">
          <p className="side-label">Workspace</p>
          {WORKSPACE.map(({ key, label, icon: Icon, view: itemView }) => (
            <button
              key={key}
              type="button"
              className={`side-item${view === itemView ? ' active' : ''}`}
              aria-current={view === itemView ? 'page' : undefined}
              onClick={() => go(itemView)}
            >
              <span className="side-icon" aria-hidden="true">
                <Icon />
              </span>
              <span className="side-name">{label}</span>
            </button>
          ))}
        </nav>

        {categories.length > 0 && (
          <nav className="side-nav" aria-label="Projects and categories">
            <p className="side-label">Projects</p>
            <button
              type="button"
              className={`side-item${view === 'tasks' && activeCategory === 'all' ? ' active' : ''}`}
              onClick={() => onCategory('all')}
            >
              <span className="side-icon" aria-hidden="true">
                <IconList />
              </span>
              <span className="side-name">All projects</span>
            </button>
            {categories.map((category) => (
              <button
                key={category.name}
                type="button"
                className={`side-item${
                  view === 'tasks' && activeCategory === category.name ? ' active' : ''
                }`}
                title={category.name}
                onClick={() => onCategory(category.name)}
              >
                <span className="side-icon" aria-hidden="true">
                  <span className="side-category-dot" />
                </span>
                <span className="side-name">{category.name}</span>
                <span className="side-count">{category.count}</span>
              </button>
            ))}
          </nav>
        )}

        <nav className="side-nav" aria-label="Workspaces">
          <p className="side-label">Teams</p>
          <button
            type="button"
            className={`side-item${activeTeamId === null ? ' active' : ''}`}
            aria-current={activeTeamId === null ? 'page' : undefined}
            onClick={() => {
              onSelectTeam(null);
              onClose();
            }}
          >
            <span className="side-icon" aria-hidden="true">
              <IconDashboard />
            </span>
            <span className="side-name">Personal</span>
          </button>

          {teams.length === 0 && <p className="side-empty">No teams yet.</p>}
          {teams.map((team) => (
            <button
              key={team.id}
              type="button"
              className={`side-item${activeTeamId === team.id ? ' active' : ''}`}
              aria-current={activeTeamId === team.id ? 'page' : undefined}
              onClick={() => {
                onSelectTeam(team.id);
                onClose();
              }}
              title={team.name}
            >
              <span className="side-icon" aria-hidden="true">
                <IconUsers />
              </span>
              <span className="side-name">{team.name}</span>
              <span
                className="side-count"
                title={`${team.members.length} member${team.members.length === 1 ? '' : 's'}`}
              >
                {team.members.length}
              </span>
            </button>
          ))}

          {creating ? (
            <form className="side-create" onSubmit={handleCreate}>
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Team name"
                maxLength={60}
                aria-label="Team name"
                autoFocus
              />
              <button type="submit" className="mini-btn" disabled={!name.trim() || busy}>
                {busy ? '…' : 'Create'}
              </button>
              <button
                type="button"
                className="icon-btn"
                aria-label="Cancel creating a team"
                onClick={() => {
                  setCreating(false);
                  setName('');
                }}
              >
                <IconX />
              </button>
            </form>
          ) : (
            <button type="button" className="side-add" onClick={() => setCreating(true)}>
              <IconPlus /> Create team
            </button>
          )}
        </nav>
      </div>

      <div className="side-account">
        <span className="avatar small" aria-hidden="true">
          {initials(user.email)}
        </span>
        <div className="side-account-copy">
          <span className="account-email" title={user.email}>
            {user.email}
          </span>
          <span className="account-plan">Personal workspace</span>
        </div>
        <button
          type="button"
          className="icon-btn"
          onClick={onSignOut}
          title="Sign out"
          aria-label="Sign out"
        >
          <IconLogout />
        </button>
      </div>
    </aside>
  );
}
