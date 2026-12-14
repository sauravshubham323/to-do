import type { Todo } from './types';
import { dueMoment, formatDueLabel } from './date';

export type NotificationType = 'overdue' | 'due' | 'completed' | 'update';

export interface NotificationPrefs {
  overdue: boolean;
  due: boolean;
  completed: boolean;
  update: boolean;
}

export const DEFAULT_NOTIFICATION_PREFS: NotificationPrefs = {
  overdue: true,
  due: true,
  completed: true,
  update: true,
};

export interface AppNotification {
  id: string;
  type: NotificationType;
  title: string;
  body: string;
  at: number;
  todoId: string;
}

const DAY = 86400000;

function startOfToday(): number {
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

function daysUntil(iso: string): number {
  const [year, month, day] = iso.split('-').map(Number);
  const due = new Date(year, month - 1, day).getTime();
  return Math.round((due - startOfToday()) / DAY);
}

/**
 * Notifications are derived from the real task list so they always match the
 * current data. Read state and preferences are stored by the caller.
 */
export function buildNotifications(
  todos: Todo[],
  prefs: NotificationPrefs,
): AppNotification[] {
  const list: AppNotification[] = [];
  const now = Date.now();

  for (const todo of todos) {
    if (!todo.done && todo.dueDate) {
      const moment = dueMoment(todo);
      if (moment !== null && moment < now) {
        list.push({
          id: `overdue:${todo.id}:${todo.dueDate}`,
          type: 'overdue',
          title: 'Task overdue',
          body: `${todo.text} was due ${formatDueLabel(todo)}.`,
          at: moment,
          todoId: todo.id,
        });
      } else if (moment !== null) {
        const days = daysUntil(todo.dueDate);
        if (days >= 0 && days <= 2) {
          list.push({
            id: `due:${todo.id}:${todo.dueDate}`,
            type: 'due',
            title: days === 0 ? 'Due today' : 'Deadline approaching',
            body: `${todo.text} is due ${formatDueLabel(todo)}.`,
            at: moment - DAY,
            todoId: todo.id,
          });
        }
      }
    }

    if (todo.done && todo.completedAt) {
      list.push({
        id: `completed:${todo.id}:${todo.completedAt}`,
        type: 'completed',
        title: 'Task completed',
        body: `${todo.text} was completed.`,
        at: todo.completedAt,
        todoId: todo.id,
      });
    }

    for (const note of todo.notes) {
      list.push({
        id: `update:${todo.id}:${note.id}`,
        type: 'update',
        title: 'Progress update',
        body: `${todo.text} — ${note.text}`,
        at: note.createdAt,
        todoId: todo.id,
      });
    }
  }

  return list
    .filter((item) => prefs[item.type])
    .sort((a, b) => b.at - a.at)
    .slice(0, 60);
}

export function relativeTime(timestamp: number): string {
  const diff = Date.now() - timestamp;
  if (diff < 0) return 'Upcoming';
  if (diff < 60_000) return 'Just now';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
  if (diff < 7 * 86_400_000) return `${Math.floor(diff / 86_400_000)}d ago`;
  return new Date(timestamp).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}
