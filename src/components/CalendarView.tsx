import { useMemo, useState } from 'react';
import { isOverdue, todayISO } from '../date';
import type { Todo } from '../types';
import {
  IconCalendar,
  IconChevronLeft,
  IconChevronRight,
  IconPlus,
} from './icons';

interface Props {
  todos: Todo[];
  weekStartsMonday?: boolean;
  onOpenTask: (id: string) => void;
  onCreateOnDate: (date: string) => void;
}

const WEEKDAYS_SUNDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const WEEKDAYS_MONDAY = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function toISO(date: Date): string {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
}

function monthCells(anchor: Date, weekStartsMonday: boolean): Date[] {
  const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
  const start = new Date(first);
  const offset = weekStartsMonday ? (first.getDay() + 6) % 7 : first.getDay();
  start.setDate(first.getDate() - offset);
  return Array.from({ length: 42 }, (_, index) => {
    const date = new Date(start);
    date.setDate(start.getDate() + index);
    return date;
  });
}

const PRIORITY_ORDER = { high: 0, normal: 1, low: 2 } as const;

export function CalendarView({
  todos,
  weekStartsMonday = false,
  onOpenTask,
  onCreateOnDate,
}: Props) {
  const [anchor, setAnchor] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });

  const cells = useMemo(() => monthCells(anchor, weekStartsMonday), [anchor, weekStartsMonday]);
  const weekdays = weekStartsMonday ? WEEKDAYS_MONDAY : WEEKDAYS_SUNDAY;
  const today = todayISO();

  const byDate = useMemo(() => {
    const map = new Map<string, Todo[]>();
    for (const todo of todos) {
      if (!todo.dueDate) continue;
      const list = map.get(todo.dueDate) ?? [];
      list.push(todo);
      map.set(todo.dueDate, list);
    }
    for (const list of map.values()) {
      list.sort(
        (a, b) =>
          Number(a.done) - Number(b.done) ||
          PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority],
      );
    }
    return map;
  }, [todos]);

  const monthTodos = useMemo(
    () =>
      todos.filter((todo) => {
        if (!todo.dueDate) return false;
        const [year, month] = todo.dueDate.split('-').map(Number);
        return year === anchor.getFullYear() && month === anchor.getMonth() + 1;
      }),
    [todos, anchor],
  );

  const monthDone = monthTodos.filter((todo) => todo.done).length;
  const monthOverdue = monthTodos.filter(isOverdue).length;

  function shift(delta: number) {
    setAnchor((current) => new Date(current.getFullYear(), current.getMonth() + delta, 1));
  }

  const label = anchor.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });

  return (
    <section className="calendar">
      <header className="calendar-head">
        <div>
          <p className="eyebrow">
            <IconCalendar /> Calendar
          </p>
          <h1>{label}</h1>
          <p className="calendar-sub">
            {monthTodos.length === 0
              ? 'No tasks scheduled this month.'
              : `${monthTodos.length} scheduled · ${monthDone} done · ${monthOverdue} overdue`}
          </p>
        </div>
        <div className="calendar-actions">
          <div className="calendar-nav">
            <button
              type="button"
              className="icon-btn"
              aria-label="Previous month"
              onClick={() => shift(-1)}
            >
              <IconChevronLeft />
            </button>
            <button
              type="button"
              className="btn-ghost"
              onClick={() => {
                const now = new Date();
                setAnchor(new Date(now.getFullYear(), now.getMonth(), 1));
              }}
            >
              Today
            </button>
            <button
              type="button"
              className="icon-btn"
              aria-label="Next month"
              onClick={() => shift(1)}
            >
              <IconChevronRight />
            </button>
          </div>
          <button type="button" className="btn-primary" onClick={() => onCreateOnDate(today)}>
            <IconPlus /> New task
          </button>
        </div>
      </header>

      <div className="calendar-legend">
        <span>
          <i className="priority-dot high" /> High priority
        </span>
        <span>
          <i className="priority-dot normal" /> Normal
        </span>
        <span>
          <i className="priority-dot low" /> Low
        </span>
        <span className="calendar-legend-hint">Click a day to schedule a task</span>
      </div>

      <div className="calendar-grid">
        {weekdays.map((day) => (
          <div className="calendar-weekday" key={day}>
            {day}
          </div>
        ))}

        {cells.map((date) => {
          const iso = toISO(date);
          const inMonth = date.getMonth() === anchor.getMonth();
          const tasks = byDate.get(iso) ?? [];
          const isToday = iso === today;
          return (
            <div
              key={iso}
              className={`cal-cell${inMonth ? '' : ' outside'}${isToday ? ' today' : ''}`}
            >
              <div className="cal-cell-head">
                <button
                  type="button"
                  className="cal-day"
                  aria-label={`Create a task on ${date.toLocaleDateString()}`}
                  onClick={() => onCreateOnDate(iso)}
                >
                  <span>{date.getDate()}</span>
                </button>
                {tasks.length > 0 && <span className="cal-count">{tasks.length}</span>}
              </div>

              <div className="cal-chips">
                {tasks.slice(0, 3).map((todo) => (
                  <button
                    type="button"
                    key={todo.id}
                    className={`cal-chip ${todo.priority}${todo.done ? ' done' : ''}`}
                    title={todo.text}
                    onClick={() => onOpenTask(todo.id)}
                  >
                    <span className="cal-chip-dot" aria-hidden="true" />
                    <span className="cal-chip-text">{todo.text}</span>
                  </button>
                ))}
                {tasks.length > 3 && (
                  <span className="cal-more">+{tasks.length - 3} more</span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
