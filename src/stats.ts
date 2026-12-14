import type { Todo } from './types';

const DAY = 86_400_000;

function dayKey(timestamp: number): string {
  const date = new Date(timestamp);
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
}

function startOfDay(timestamp: number): number {
  const date = new Date(timestamp);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

export interface StreakSummary {
  /** Consecutive days with at least one completed task, ending today or yesterday. */
  current: number;
  /** Longest streak found in the data. */
  best: number;
  /** Tasks completed today. */
  today: number;
}

/** Streaks are derived from real completion timestamps, never stored separately. */
export function completionStreak(todos: Todo[]): StreakSummary {
  const days = new Set<string>();
  let today = 0;
  const todayStart = startOfDay(Date.now());

  for (const todo of todos) {
    if (todo.completedAt === null) continue;
    days.add(dayKey(todo.completedAt));
    if (todo.completedAt >= todayStart && todo.completedAt < todayStart + DAY) today += 1;
  }

  if (days.size === 0) return { current: 0, best: 0, today };

  // Walk backwards from today; a streak may still be alive if yesterday was the
  // last active day (the current day is not over yet).
  let current = 0;
  let cursor = todayStart;
  if (!days.has(dayKey(cursor))) cursor -= DAY;
  while (days.has(dayKey(cursor))) {
    current += 1;
    cursor -= DAY;
  }

  // Longest run anywhere in the data.
  const sorted = Array.from(days)
    .map((key) => {
      const [year, month, day] = key.split('-').map(Number);
      return new Date(year, month - 1, day).getTime();
    })
    .sort((a, b) => a - b);

  let best = 0;
  let run = 0;
  let previous: number | null = null;
  for (const day of sorted) {
    run = previous !== null && day - previous === DAY ? run + 1 : 1;
    best = Math.max(best, run);
    previous = day;
  }

  return { current, best, today };
}
