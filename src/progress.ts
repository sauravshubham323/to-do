import type { Todo } from './types';

/** Percentage derived from ticked parts, or null when there are no parts. */
export function partsProgress(todo: Pick<Todo, 'subtasks'>): number | null {
  if (todo.subtasks.length === 0) return null;
  const done = todo.subtasks.filter((part) => part.done).length;
  return Math.round((done / todo.subtasks.length) * 100);
}

/** Manual override wins; otherwise fall back to the parts checklist. */
export function effectiveProgress(todo: Pick<Todo, 'subtasks' | 'progress'>): number | null {
  return todo.progress ?? partsProgress(todo);
}

export function progressSource(todo: Pick<Todo, 'subtasks' | 'progress'>): 'manual' | 'parts' | 'none' {
  if (todo.progress !== null) return 'manual';
  return todo.subtasks.length > 0 ? 'parts' : 'none';
}
