import { useEffect, useMemo, useState } from 'react';
import type { TodoUpdater } from '../App';
import { dueMoment, formatDueLabel, isOverdue } from '../date';
import { effectiveProgress } from '../progress';
import type { Todo } from '../types';
import {
  IconCheck,
  IconCheckCircle,
  IconClock,
  IconFocus,
  IconPlay,
  IconStar,
  IconX,
} from './icons';

interface Props {
  todos: Todo[];
  focusMinutes: number;
  completedToday: number;
  onUpdate: (id: string, updater: TodoUpdater) => void;
  onOpenTask: (id: string) => void;
  onNewTask: () => void;
  onExit: () => void;
}

const PRIORITY_ORDER = { high: 0, normal: 1, low: 2 } as const;

function formatClock(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(rest).padStart(2, '0')}`;
}

export function FocusView({
  todos,
  focusMinutes,
  completedToday,
  onUpdate,
  onOpenTask,
  onNewTask,
  onExit,
}: Props) {
  const queue = useMemo(
    () =>
      todos
        .filter((todo) => !todo.done)
        .sort(
          (a, b) =>
            (dueMoment(a) ?? Number.MAX_SAFE_INTEGER) - (dueMoment(b) ?? Number.MAX_SAFE_INTEGER) ||
            PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority],
        ),
    [todos],
  );

  const [activeId, setActiveId] = useState<string | null>(null);
  const total = focusMinutes * 60;
  const [remaining, setRemaining] = useState(total);
  const [running, setRunning] = useState(false);

  const active = queue.find((todo) => todo.id === activeId) ?? queue[0] ?? null;

  // Keep a valid selection as tasks are completed or removed.
  useEffect(() => {
    if (!active) {
      setActiveId(null);
      return;
    }
    if (active.id !== activeId) setActiveId(active.id);
  }, [active, activeId]);

  // A new task resets the clock.
  useEffect(() => {
    setRemaining(focusMinutes * 60);
    setRunning(false);
  }, [active?.id, focusMinutes]);

  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => {
      setRemaining((value) => {
        if (value <= 1) {
          window.clearInterval(timer);
          setRunning(false);
          return 0;
        }
        return value - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [running]);

  const percent = total > 0 ? Math.round(((total - remaining) / total) * 100) : 0;
  const finished = remaining === 0;

  function complete() {
    if (!active) return;
    const next = queue.find((todo) => todo.id !== active.id) ?? null;
    onUpdate(active.id, () => ({ done: true }));
    setActiveId(next ? next.id : null);
    setRunning(false);
  }

  const rest = queue.filter((todo) => todo.id !== active?.id).slice(0, 6);
  const ring = 2 * Math.PI * 74;

  return (
    <section className="focus-view">
      <header className="focus-head">
        <div>
          <p className="eyebrow">
            <IconFocus /> Focus mode
          </p>
          <h1>One task at a time</h1>
          <p className="focus-sub">
            {focusMinutes}-minute sessions · {completedToday} completed today
          </p>
        </div>
        <button type="button" className="btn-ghost" onClick={onExit}>
          <IconX /> Leave focus
        </button>
      </header>

      {!active ? (
        <div className="focus-empty card">
          <span className="focus-empty-icon" aria-hidden="true">
            <IconCheckCircle />
          </span>
          <h2>Nothing left in the queue</h2>
          <p>Every task is complete. Add something new, or take the win.</p>
          <button type="button" className="btn-primary" onClick={onNewTask}>
            Add a task
          </button>
        </div>
      ) : (
        <div className="focus-layout">
          <article className="card focus-stage">
            <div className="focus-ring-wrap">
              <svg viewBox="0 0 168 168" className="focus-ring" role="img" aria-label={`${percent}% of the session elapsed`}>
                <circle cx="84" cy="84" r="74" className="focus-ring-track" />
                <circle
                  cx="84"
                  cy="84"
                  r="74"
                  className="focus-ring-value"
                  strokeDasharray={ring}
                  strokeDashoffset={ring - (ring * percent) / 100}
                />
              </svg>
              <div className="focus-ring-copy">
                <strong>{formatClock(remaining)}</strong>
                <span>{finished ? 'Session complete' : running ? 'In progress' : 'Ready'}</span>
              </div>
            </div>

            <div className="focus-task">
              <div className="focus-task-meta">
                {active.priority !== 'normal' && (
                  <span className={`badge ${active.priority}`}>
                    {active.priority === 'high' ? 'High' : 'Low'}
                  </span>
                )}
                {active.category && <span className="badge category">{active.category}</span>}
                {active.dueDate && (
                  <span className={`badge due${isOverdue(active) ? ' overdue' : ''}`}>
                    {formatDueLabel(active)}
                  </span>
                )}
                {active.starred && (
                  <span className="focus-star" title="Important">
                    <IconStar />
                  </span>
                )}
              </div>
              <h2>{active.text}</h2>
              <button
                type="button"
                className="link-btn"
                onClick={() => onOpenTask(active.id)}
              >
                Open details
              </button>
              {effectiveProgress(active) !== null && (
                <div className="focus-task-progress">
                  <i style={{ width: `${effectiveProgress(active)}%` }} />
                </div>
              )}
            </div>

            <div className="focus-controls">
              <button
                type="button"
                className="btn-primary focus-start"
                onClick={() => {
                  if (finished) setRemaining(total);
                  setRunning((value) => !value);
                }}
              >
                {running ? <IconClock /> : <IconPlay />}
                {running ? 'Pause' : finished ? 'Restart session' : 'Start session'}
              </button>
              <button
                type="button"
                className="btn-ghost"
                onClick={() => {
                  setRemaining(total);
                  setRunning(false);
                }}
              >
                Reset
              </button>
              <button type="button" className="btn-ghost focus-complete" onClick={complete}>
                <IconCheck /> Complete task
              </button>
            </div>
          </article>

          <aside className="card focus-queue">
            <header className="card-head">
              <div>
                <h2>Up next</h2>
                <p>{queue.length} task{queue.length === 1 ? '' : 's'} in the queue.</p>
              </div>
            </header>
            {rest.length === 0 ? (
              <div className="mini-empty">
                <IconCheckCircle />
                <p>This is the last one.</p>
                <span>Finish it and the queue is clear.</span>
              </div>
            ) : (
              <ul className="focus-queue-list">
                {rest.map((todo) => (
                  <li key={todo.id}>
                    <button type="button" onClick={() => setActiveId(todo.id)}>
                      <span className={`priority-dot ${todo.priority}`} aria-hidden="true" />
                      <span className="focus-queue-copy">
                        <span className="focus-queue-title">{todo.text}</span>
                        <span className="focus-queue-meta">
                          {todo.dueDate ? formatDueLabel(todo) : 'No deadline'}
                        </span>
                      </span>
                      <IconFocus />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </aside>
        </div>
      )}
    </section>
  );
}
