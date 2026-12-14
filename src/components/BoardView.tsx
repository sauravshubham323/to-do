import { useMemo, useState } from 'react';
import type { TodoUpdater } from '../App';
import { formatDueLabel, isOverdue } from '../date';
import { effectiveProgress } from '../progress';
import type { Todo } from '../types';
import {
  IconArrowLeft,
  IconArrowRight,
  IconBoard,
  IconCheckCircle,
  IconClock,
  IconInbox,
  IconPlus,
  IconStar,
} from './icons';

type ColumnKey = 'todo' | 'doing' | 'done';

interface Props {
  todos: Todo[];
  onUpdate: (id: string, updater: TodoUpdater) => void;
  onOpenTask: (id: string) => void;
  onNewTask: () => void;
}

const COLUMNS: Array<{ key: ColumnKey; title: string; hint: string }> = [
  { key: 'todo', title: 'To do', hint: 'Not started yet' },
  { key: 'doing', title: 'In progress', hint: 'Work underway' },
  { key: 'done', title: 'Done', hint: 'Completed tasks' },
];

const ORDER: ColumnKey[] = ['todo', 'doing', 'done'];

function columnOf(todo: Todo): ColumnKey {
  if (todo.done) return 'done';
  const progress = effectiveProgress(todo);
  return progress !== null && progress > 0 ? 'doing' : 'todo';
}

/** Patch that moves a task into the given column without touching anything else. */
function patchFor(column: ColumnKey): ReturnType<TodoUpdater> {
  if (column === 'done') return { done: true };
  if (column === 'doing') return { done: false, progress: 50 };
  return { done: false, progress: null };
}

export function BoardView({ todos, onUpdate, onOpenTask, onNewTask }: Props) {
  const [dragId, setDragId] = useState<string | null>(null);
  const [overColumn, setOverColumn] = useState<ColumnKey | null>(null);

  const grouped = useMemo(() => {
    const map: Record<ColumnKey, Todo[]> = { todo: [], doing: [], done: [] };
    for (const todo of todos) map[columnOf(todo)].push(todo);
    return map;
  }, [todos]);

  function move(todo: Todo, column: ColumnKey) {
    if (columnOf(todo) === column) return;
    onUpdate(todo.id, () => patchFor(column));
  }

  function shift(todo: Todo, direction: -1 | 1) {
    const index = ORDER.indexOf(columnOf(todo));
    const next = ORDER[index + direction];
    if (next) move(todo, next);
  }

  return (
    <section className="board">
      <header className="board-head">
        <div>
          <p className="eyebrow">
            <IconBoard /> Board
          </p>
          <h1>Plan the flow</h1>
          <p className="board-sub">
            Drag a task between columns, or use the arrows on each card. Moving a task to
            <strong> Done</strong> completes it.
          </p>
        </div>
        <button type="button" className="btn-primary" onClick={onNewTask}>
          <IconPlus /> New task
        </button>
      </header>

      <div className="board-grid">
        {COLUMNS.map((column) => {
          const items = grouped[column.key];
          return (
            <div
              key={column.key}
              className={`board-column${overColumn === column.key ? ' drag-over' : ''}`}
              onDragOver={(event) => {
                event.preventDefault();
                setOverColumn(column.key);
              }}
              onDragLeave={(event) => {
                if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
                setOverColumn((current) => (current === column.key ? null : current));
              }}
              onDrop={(event) => {
                event.preventDefault();
                const id = event.dataTransfer.getData('text/plain') || dragId;
                const todo = todos.find((item) => item.id === id);
                setDragId(null);
                setOverColumn(null);
                if (todo) move(todo, column.key);
              }}
            >
              <header className="board-column-head">
                <span className={`board-dot ${column.key}`} aria-hidden="true" />
                <div>
                  <h2>{column.title}</h2>
                  <p>{column.hint}</p>
                </div>
                <span className="board-count">{items.length}</span>
              </header>

              <div className="board-cards">
                {items.length === 0 ? (
                  <div className="board-empty">
                    {column.key === 'done' ? (
                      <IconCheckCircle />
                    ) : column.key === 'doing' ? (
                      <IconClock />
                    ) : (
                      <IconInbox />
                    )}
                    <p>
                      {column.key === 'done'
                        ? 'Nothing completed yet.'
                        : column.key === 'doing'
                          ? 'Drag work here when you start it.'
                          : 'Everything is in motion.'}
                    </p>
                  </div>
                ) : (
                  items.map((todo) => {
                    const progress = effectiveProgress(todo);
                    const late = isOverdue(todo);
                    const index = ORDER.indexOf(column.key);
                    return (
                      <article
                        key={todo.id}
                        className={`board-card${dragId === todo.id ? ' dragging' : ''}${
                          todo.done ? ' done' : ''
                        }`}
                        draggable
                        onDragStart={(event) => {
                          event.dataTransfer.setData('text/plain', todo.id);
                          event.dataTransfer.effectAllowed = 'move';
                          setDragId(todo.id);
                        }}
                        onDragEnd={() => {
                          setDragId(null);
                          setOverColumn(null);
                        }}
                      >
                        <div className="board-card-top">
                          <span className={`priority-dot ${todo.priority}`} aria-hidden="true" />
                          <button
                            type="button"
                            className="board-card-title"
                            onClick={() => onOpenTask(todo.id)}
                            title="Open task details"
                          >
                            {todo.text}
                          </button>
                          {todo.starred && (
                            <span className="board-star" title="Important">
                              <IconStar />
                            </span>
                          )}
                        </div>

                        <div className="board-card-meta">
                          {todo.category && <span className="badge category">{todo.category}</span>}
                          {todo.dueDate && (
                            <span className={`badge due${late ? ' overdue' : ''}`}>
                              {formatDueLabel(todo)}
                            </span>
                          )}
                          {progress !== null && progress > 0 && progress < 100 && (
                            <span className="badge progress">{progress}%</span>
                          )}
                        </div>

                        {progress !== null && progress > 0 && progress < 100 && (
                          <div className="board-progress" aria-hidden="true">
                            <i style={{ width: `${progress}%` }} />
                          </div>
                        )}

                        <div className="board-card-foot">
                          <label className="board-check">
                            <input
                              type="checkbox"
                              checked={todo.done}
                              onChange={() =>
                                onUpdate(todo.id, (current) => ({ done: !current.done }))
                              }
                              aria-label={`${todo.done ? 'Reopen' : 'Complete'} ${todo.text}`}
                            />
                            <span>{todo.done ? 'Done' : 'Mark done'}</span>
                          </label>

                          <div className="board-move">
                            <button
                              type="button"
                              className="icon-btn"
                              disabled={index === 0}
                              aria-label={`Move ${todo.text} to ${COLUMNS[index - 1]?.title ?? ''}`}
                              title="Move left"
                              onClick={() => shift(todo, -1)}
                            >
                              <IconArrowLeft />
                            </button>
                            <button
                              type="button"
                              className="icon-btn"
                              disabled={index === ORDER.length - 1}
                              aria-label={`Move ${todo.text} to ${COLUMNS[index + 1]?.title ?? ''}`}
                              title="Move right"
                              onClick={() => shift(todo, 1)}
                            >
                              <IconArrowRight />
                            </button>
                          </div>
                        </div>
                      </article>
                    );
                  })
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
