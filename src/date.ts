import type { Todo } from './types';

export function todayISO(): string {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
}

export function formatTime(hhmm: string): string {
  const [hours, minutes] = hhmm.split(':').map(Number);
  const date = new Date();
  date.setHours(hours, minutes, 0, 0);
  return date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

/** Exact moment a task is due, or null when it has no date. */
export function dueMoment(todo: Pick<Todo, 'dueDate' | 'dueTime'>): number | null {
  if (!todo.dueDate) return null;
  const [year, month, day] = todo.dueDate.split('-').map(Number);
  if (todo.dueTime) {
    const [hours, minutes] = todo.dueTime.split(':').map(Number);
    return new Date(year, month - 1, day, hours, minutes, 0, 0).getTime();
  }
  // No time given: the task is due at the end of that day.
  return new Date(year, month - 1, day, 23, 59, 59, 999).getTime();
}

export function isOverdue(todo: Todo): boolean {
  if (todo.done) return false;
  const moment = dueMoment(todo);
  return moment !== null && moment < Date.now();
}

export function formatDueDate(iso: string): string {
  const [year, month, day] = iso.split('-').map(Number);
  const due = new Date(year, month - 1, day);
  const now = new Date();
  now.setHours(0, 0, 0, 0);

  const diff = Math.round((due.getTime() - now.getTime()) / 86400000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  if (diff === -1) return 'Yesterday';

  const options: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' };
  if (due.getFullYear() !== now.getFullYear()) options.year = 'numeric';
  return due.toLocaleDateString(undefined, options);
}

/** "Today · 6:00 PM", "Nov 13", ... */
export function formatDueLabel(todo: Pick<Todo, 'dueDate' | 'dueTime'>): string {
  if (!todo.dueDate) return '';
  const label = formatDueDate(todo.dueDate);
  return todo.dueTime ? `${label} · ${formatTime(todo.dueTime)}` : label;
}

export function formatWhen(timestamp: number): string {
  const date = new Date(timestamp);
  const now = new Date();
  const sameYear = date.getFullYear() === now.getFullYear();

  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
    hour: 'numeric',
    minute: '2-digit',
  });
}
