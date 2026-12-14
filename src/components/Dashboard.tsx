import { useMemo } from 'react';
import { RISK_LABELS } from '../constants';
import { dueMoment, formatDueLabel, formatWhen, isOverdue } from '../date';
import { completionStreak } from '../stats';
import type { Filter, RiskLevel, Team, Todo, User, View } from '../types';
import { Donut, PriorityBars, Sparkline, WeekBars } from './Charts';
import {
  IconActivity,
  IconAlert,
  IconArrowUpRight,
  IconCalendar,
  IconCheckCircle,
  IconChevronRight,
  IconClock,
  IconFlame,
  IconFocus,
  IconList,
  IconPlus,
  IconSparkles,
  IconTarget,
  IconTrending,
} from './icons';

interface Props {
  user: User;
  todos: Todo[];
  activeTeam: Team | null;
  riskMap: Record<string, { risk: RiskLevel; percent: number }>;
  insights: 'idle' | 'loading' | 'ready' | 'offline';
  onOpenTask: (id: string) => void;
  onNewTask: () => void;
  onViewChange: (view: View) => void;
  onSelectFilter: (filter: Filter) => void;
}

const DAY = 86_400_000;

function greeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

function displayName(email: string): string {
  const handle = email.split('@')[0] ?? '';
  const words = handle.split(/[._-]+/).filter(Boolean);
  if (words.length === 0) return 'there';
  return words
    .map((word) => (/^\d+$/.test(word) ? word : word.charAt(0).toUpperCase() + word.slice(1)))
    .join(' ');
}

function startOfDay(timestamp: number): number {
  const date = new Date(timestamp);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

interface ActivityEntry {
  id: string;
  at: number;
  kind: 'created' | 'completed' | 'note';
  title: string;
  detail: string;
  todoId: string;
}

export function Dashboard({
  user,
  todos,
  activeTeam,
  riskMap,
  insights,
  onOpenTask,
  onNewTask,
  onViewChange,
  onSelectFilter,
}: Props) {
  const pending = useMemo(() => todos.filter((todo) => !todo.done), [todos]);
  const done = todos.length - pending.length;
  const overdue = useMemo(() => todos.filter(isOverdue), [todos]);
  const percent = todos.length ? Math.round((done / todos.length) * 100) : 0;
  const streak = useMemo(() => completionStreak(todos), [todos]);

  const upcoming = useMemo(() => {
    const now = Date.now();
    return pending
      .filter((todo) => {
        const moment = dueMoment(todo);
        return moment !== null && moment >= now && moment <= now + 7 * DAY;
      })
      .sort((a, b) => (dueMoment(a) ?? 0) - (dueMoment(b) ?? 0));
  }, [pending]);

  const upcomingSoon = useMemo(() => {
    return pending
      .filter((todo) => todo.dueDate)
      .sort((a, b) => (dueMoment(a) ?? 0) - (dueMoment(b) ?? 0))
      .slice(0, 5);
  }, [pending]);

  const priorityCounts = useMemo(
    () => ({
      high: pending.filter((todo) => todo.priority === 'high').length,
      normal: pending.filter((todo) => todo.priority === 'normal').length,
      low: pending.filter((todo) => todo.priority === 'low').length,
    }),
    [pending],
  );

  const week = useMemo(() => {
    const today = startOfDay(Date.now());
    return Array.from({ length: 7 }, (_, index) => {
      const dayStart = today - (6 - index) * DAY;
      const dayEnd = dayStart + DAY;
      const count = todos.filter(
        (todo) =>
          todo.completedAt !== null && todo.completedAt >= dayStart && todo.completedAt < dayEnd,
      ).length;
      return {
        label: new Date(dayStart).toLocaleDateString(undefined, { weekday: 'short' }).slice(0, 2),
        value: count,
      };
    });
  }, [todos]);

  const activity = useMemo(() => {
    const entries: ActivityEntry[] = [];
    for (const todo of todos) {
      entries.push({
        id: `created:${todo.id}`,
        at: todo.createdAt,
        kind: 'created',
        title: `Added “${todo.text}”`,
        detail: todo.category || 'Task',
        todoId: todo.id,
      });
      if (todo.done && todo.completedAt !== null) {
        entries.push({
          id: `completed:${todo.id}`,
          at: todo.completedAt,
          kind: 'completed',
          title: `Completed “${todo.text}”`,
          detail: 'Marked as done',
          todoId: todo.id,
        });
      }
      for (const note of todo.notes) {
        entries.push({
          id: `note:${todo.id}:${note.id}`,
          at: note.createdAt,
          kind: 'note',
          title: `Progress update on “${todo.text}”`,
          detail: note.text,
          todoId: todo.id,
        });
      }
    }
    return entries.sort((a, b) => b.at - a.at).slice(0, 6);
  }, [todos]);

  const atRisk = useMemo(() => {
    return pending
      .filter((todo) => {
        const risk = riskMap[todo.id]?.risk;
        return risk === 'high' || risk === 'critical';
      })
      .sort(
        (a, b) => (riskMap[b.id]?.percent ?? 0) - (riskMap[a.id]?.percent ?? 0),
      )
      .slice(0, 4);
  }, [pending, riskMap]);

  const categories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const todo of pending) {
      const key = todo.category || 'Uncategorised';
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const rows = Array.from(counts.entries())
      .map(([label, value]) => ({ label, value }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 4);
    const max = Math.max(1, ...rows.map((row) => row.value));
    return { rows, max };
  }, [pending]);

  const nextDeadline = upcomingSoon[0];
  const heroSub =
    overdue.length > 0
      ? `${overdue.length} overdue and ${upcoming.length} due this week. Clear the urgent items first.`
      : nextDeadline
        ? `You are on track. ${pending.length} open task${
            pending.length === 1 ? '' : 's'
          }, next deadline ${formatDueLabel(nextDeadline).toLowerCase()}.`
        : pending.length > 0
          ? `${pending.length} open task${pending.length === 1 ? '' : 's'} and no deadlines this week.`
          : 'Everything is wrapped up. A great moment to plan what comes next.';

  const stats = [
    {
      key: 'pending',
      label: 'Pending',
      value: pending.length,
      hint: 'Open tasks',
      tone: 'accent',
      icon: IconClock,
      filter: 'pending' as Filter,
    },
    {
      key: 'completed',
      label: 'Completed',
      value: done,
      hint: `${percent}% of all tasks`,
      tone: 'success',
      icon: IconCheckCircle,
      filter: 'done' as Filter,
    },
    {
      key: 'overdue',
      label: 'Overdue',
      value: overdue.length,
      hint: overdue.length > 0 ? 'Needs attention' : 'Nothing overdue',
      tone: 'danger',
      icon: IconAlert,
      filter: 'overdue' as Filter,
    },
    {
      key: 'upcoming',
      label: 'Due this week',
      value: upcoming.length,
      hint: 'Next 7 days',
      tone: 'warning',
      icon: IconCalendar,
      filter: 'pending' as Filter,
    },
  ];

  const sparkValues = week.map((item) => item.value);

  return (
    <div className="dashboard">
      <section className="hero">
        <div className="hero-copy">
          <p className="eyebrow">
            <IconSparkles />
            {activeTeam ? `${activeTeam.name} workspace` : 'Personal workspace'} ·{' '}
            {new Date().toLocaleDateString(undefined, {
              weekday: 'long',
              month: 'long',
              day: 'numeric',
            })}
          </p>
          <h1>
            {greeting()}, {displayName(user.email)}
            <span className="hero-dot">.</span>
          </h1>
          <p className="hero-sub">{heroSub}</p>
          <div className="hero-actions">
            <button type="button" className="btn-primary" onClick={onNewTask}>
              <IconPlus />
              Create task
            </button>
            <button
              type="button"
              className="btn-ghost"
              onClick={() => {
                onSelectFilter('all');
                onViewChange('tasks');
              }}
            >
              <IconList />
              View all tasks
            </button>
            <button
              type="button"
              className="btn-ghost"
              onClick={() => onViewChange('focus')}
            >
              <IconFocus />
              Focus mode
            </button>
            <span
              className={`streak-pill${streak.current > 0 ? ' active' : ''}`}
              title={
                streak.best > 0
                  ? `Best streak: ${streak.best} day${streak.best === 1 ? '' : 's'}`
                  : 'Complete a task to start a streak'
              }
            >
              <IconFlame />
              <strong>{streak.current}</strong>
              <span>day streak</span>
            </span>
          </div>
        </div>

        <div className="hero-progress">
          <Donut value={percent} size={136} stroke={11}>
            <strong>{percent}%</strong>
            <span>complete</span>
          </Donut>
          <div className="hero-progress-copy">
            <span className="hero-progress-label">Overall progress</span>
            <strong>
              {done} of {todos.length} tasks done
            </strong>
            <span className="hero-progress-note">
              {todos.length === 0
                ? 'Add your first task to get started.'
                : `${pending.length} remaining · ${overdue.length} overdue`}
            </span>
            <div className="hero-spark">
              <Sparkline values={sparkValues} width={132} height={34} />
              <span>Last 7 days</span>
            </div>
          </div>
        </div>
      </section>

      <section className="stat-grid" aria-label="Task overview">
        {stats.map((stat) => {
          const Icon = stat.icon;
          return (
            <button
              type="button"
              key={stat.key}
              className={`stat-card tone-${stat.tone}`}
              onClick={() => {
                onSelectFilter(stat.filter);
                onViewChange('tasks');
              }}
            >
              <span className="stat-icon">
                <Icon />
              </span>
              <span className="stat-body">
                <span className="stat-label">{stat.label}</span>
                <strong className="stat-value">{stat.value}</strong>
                <span className="stat-hint">{stat.hint}</span>
              </span>
              <IconArrowUpRight className="stat-arrow" />
            </button>
          );
        })}
      </section>

      <section className="dash-grid">
        <article className="card chart-card">
          <header className="card-head">
            <div>
              <h2>
                <IconTrending /> Completion rhythm
              </h2>
              <p>Tasks finished each day over the last week.</p>
            </div>
            <span className="card-chip">{week.reduce((sum, item) => sum + item.value, 0)} done</span>
          </header>
          <WeekBars data={week} />
        </article>

        <article className="card priority-card">
          <header className="card-head">
            <div>
              <h2>
                <IconTarget /> Priority mix
              </h2>
              <p>Where your open workload sits.</p>
            </div>
          </header>
          <PriorityBars counts={priorityCounts} />
          <div className="card-foot">
            <span>{pending.length} open tasks</span>
            <button
              type="button"
              className="link-btn"
              onClick={() => {
                onSelectFilter('pending');
                onViewChange('tasks');
              }}
            >
              Review pending <IconChevronRight />
            </button>
          </div>
        </article>

        <article className="card deadlines-card">
          <header className="card-head">
            <div>
              <h2>
                <IconCalendar /> Upcoming deadlines
              </h2>
              <p>The next tasks on the clock.</p>
            </div>
            <button
              type="button"
              className="link-btn"
              onClick={() => onViewChange('calendar')}
            >
              Calendar <IconChevronRight />
            </button>
          </header>
          {upcomingSoon.length === 0 ? (
            <div className="mini-empty">
              <IconCalendar />
              <p>No deadlines scheduled.</p>
              <span>Add a due date to keep this list alive.</span>
            </div>
          ) : (
            <ul className="deadline-list">
              {upcomingSoon.map((todo) => {
                const moment = dueMoment(todo);
                const late = isOverdue(todo);
                const today = moment !== null && startOfDay(moment) === startOfDay(Date.now());
                return (
                  <li key={todo.id}>
                    <button type="button" onClick={() => onOpenTask(todo.id)}>
                      <span
                        className={`deadline-date${late ? ' late' : today ? ' today' : ''}`}
                      >
                        <strong>
                          {new Date(`${todo.dueDate}T00:00:00`).toLocaleDateString(undefined, {
                            day: 'numeric',
                          })}
                        </strong>
                        <span>
                          {new Date(`${todo.dueDate}T00:00:00`).toLocaleDateString(undefined, {
                            month: 'short',
                          })}
                        </span>
                      </span>
                      <span className="deadline-copy">
                        <span className="deadline-title">{todo.text}</span>
                        <span className="deadline-meta">
                          {formatDueLabel(todo)}
                          {todo.category ? ` · ${todo.category}` : ''}
                        </span>
                      </span>
                      <span className={`priority-dot ${todo.priority}`} aria-hidden="true" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </article>

        <article className="card activity-card">
          <header className="card-head">
            <div>
              <h2>
                <IconActivity /> Recent activity
              </h2>
              <p>What changed in this workspace.</p>
            </div>
          </header>
          {activity.length === 0 ? (
            <div className="mini-empty">
              <IconActivity />
              <p>No activity yet.</p>
              <span>Create a task to start your timeline.</span>
            </div>
          ) : (
            <ul className="activity-list">
              {activity.map((entry) => (
                <li key={entry.id}>
                  <button type="button" onClick={() => onOpenTask(entry.todoId)}>
                    <span className={`activity-icon ${entry.kind}`}>
                      {entry.kind === 'completed' ? (
                        <IconCheckCircle />
                      ) : entry.kind === 'note' ? (
                        <IconActivity />
                      ) : (
                        <IconPlus />
                      )}
                    </span>
                    <span className="activity-copy">
                      <span className="activity-title">{entry.title}</span>
                      <span className="activity-detail">{entry.detail}</span>
                    </span>
                    <span className="activity-time">{formatWhen(entry.at)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </article>

        <article className="card risk-card">
          <header className="card-head">
            <div>
              <h2>
                <IconAlert /> At-risk tasks
              </h2>
              <p>Predicted delay risk from the ML model.</p>
            </div>
            {insights === 'loading' && <span className="card-chip">Scoring…</span>}
          </header>
          {insights === 'offline' ? (
            <div className="mini-empty">
              <IconAlert />
              <p>ML insights offline.</p>
              <span>Risk badges stay hidden until the prediction service is reachable.</span>
            </div>
          ) : atRisk.length === 0 ? (
            <div className="mini-empty">
              <IconCheckCircle />
              <p>No high-risk tasks.</p>
              <span>
                {insights === 'ready'
                  ? 'Every open task is predicted to finish on time.'
                  : 'Risk scores will appear once the model responds.'}
              </span>
            </div>
          ) : (
            <ul className="risk-list">
              {atRisk.map((todo) => {
                const risk = riskMap[todo.id];
                if (!risk) return null;
                return (
                  <li key={todo.id}>
                    <button type="button" onClick={() => onOpenTask(todo.id)}>
                      <span className="risk-copy">
                        <span className="risk-title">{todo.text}</span>
                        <span className="risk-meta">
                          {formatDueLabel(todo) || 'No deadline'} · {todo.category}
                        </span>
                      </span>
                      <span className={`risk-badge ${risk.risk}`}>
                        {RISK_LABELS[risk.risk] ?? risk.risk}
                        {` · ${risk.percent.toFixed(0)}%`}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </article>

        <article className="card focus-card">
          <header className="card-head">
            <div>
              <h2>
                <IconList /> Focus areas
              </h2>
              <p>Open tasks by category.</p>
            </div>
          </header>
          {categories.rows.length === 0 ? (
            <div className="mini-empty">
              <IconList />
              <p>No open tasks.</p>
              <span>Categories appear as you add tasks.</span>
            </div>
          ) : (
            <ul className="focus-list">
              {categories.rows.map((row) => (
                <li key={row.label}>
                  <div className="focus-head">
                    <span>{row.label}</span>
                    <strong>{row.value}</strong>
                  </div>
                  <div className="focus-track">
                    <i style={{ width: `${Math.max(6, (row.value / categories.max) * 100)}%` }} />
                  </div>
                </li>
              ))}
            </ul>
          )}
          <div className="card-foot">
            <span>{categories.rows.length} active categories</span>
            <button type="button" className="link-btn" onClick={() => onViewChange('tasks')}>
              Open tasks <IconChevronRight />
            </button>
          </div>
        </article>
      </section>

      <section className="card momentum-card">
        <div className="momentum-icon">
          <IconSparkles />
        </div>
        <div>
          <h2>
            {percent >= 80
              ? 'Momentum is strong'
              : percent >= 40
                ? 'Steady progress'
                : 'Room to build momentum'}
          </h2>
          <p>
            {percent >= 80
              ? 'You have cleared most of the board. Finish the last few tasks to close the loop.'
              : percent >= 40
                ? 'You are moving in the right direction. A short focus block could clear the next milestone.'
                : 'Pick one high-priority task and schedule a focused block. Small wins compound quickly.'}
          </p>
        </div>
        <button type="button" className="btn-ghost" onClick={() => onViewChange('focus')}>
          <IconFocus /> Start focus session
        </button>
      </section>
    </div>
  );
}
