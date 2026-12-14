import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { TodoUpdater } from '../App';
import { CATEGORY_OPTIONS, DEFAULT_CATEGORY } from '../constants';
import type { NewTodo, Priority, Todo } from '../types';
import { PredictionPanel } from './PredictionPanel';
import { IconTrash, IconX } from './icons';

interface Props {
  mode: 'create' | 'edit';
  todo?: Todo | null;
  defaultDate?: string;
  defaultPriority?: Priority;
  defaultCategory?: string;
  onClose: () => void;
  onCreate?: (input: NewTodo) => Promise<void> | void;
  onUpdate?: (id: string, updater: TodoUpdater) => void;
  onDelete?: (id: string) => void;
}

export function TaskModal({
  mode,
  todo = null,
  defaultDate = '',
  defaultPriority = 'normal',
  defaultCategory = DEFAULT_CATEGORY,
  onClose,
  onCreate,
  onUpdate,
  onDelete,
}: Props) {
  const isEdit = mode === 'edit' && Boolean(todo);
  const [text, setText] = useState(todo?.text ?? '');
  const [dueDate, setDueDate] = useState(todo?.dueDate ?? defaultDate);
  const [dueTime, setDueTime] = useState(todo?.dueTime ?? '');
  const [priority, setPriority] = useState<Priority>(todo?.priority ?? defaultPriority);
  const [category, setCategory] = useState(todo?.category || defaultCategory);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  // Keep a legacy/custom category selectable instead of silently showing
  // a different one when the task was saved outside the preset list.
  const categoryOptions = (CATEGORY_OPTIONS as readonly string[]).includes(category)
    ? [...CATEGORY_OPTIONS]
    : [category, ...CATEGORY_OPTIONS];

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    inputRef.current?.focus();
    inputRef.current?.select();

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose();
    }
    document.addEventListener('keydown', onKeyDown);

    return () => {
      document.body.style.overflow = previous;
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = text.trim();
    if (!value) {
      setError('Give the task a short, clear title.');
      inputRef.current?.focus();
      return;
    }
    if (submitting) return;

    setSubmitting(true);
    setError('');
    try {
      if (isEdit && todo) {
        const next = {
          text: value,
          dueDate,
          dueTime: dueDate ? dueTime : '',
          priority,
          category,
        };
        onUpdate?.(todo.id, () => next);
      } else {
        await onCreate?.({
          text: value,
          dueDate,
          dueTime: dueDate ? dueTime : '',
          priority,
          category,
        });
      }
      onClose();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="task-modal-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="modal-head">
          <div>
            <p className="eyebrow">{isEdit ? 'Edit task' : 'New task'}</p>
            <h2 id="task-modal-title">{isEdit ? 'Refine the details' : 'What needs to be done?'}</h2>
          </div>
          <button type="button" className="icon-btn" aria-label="Close dialog" onClick={onClose}>
            <IconX />
          </button>
        </header>

        <form className="modal-form" onSubmit={handleSubmit} autoComplete="off">
          <label className="modal-field">
            <span>Task</span>
            <input
              ref={inputRef}
              value={text}
              onChange={(event) => setText(event.target.value)}
              placeholder="e.g. Draft the Q4 launch brief"
              maxLength={200}
              aria-label="Task title"
            />
          </label>

          <div className="modal-grid">
            <label className="modal-field">
              <span>Deadline</span>
              <input
                type="date"
                value={dueDate}
                onChange={(event) => {
                  setDueDate(event.target.value);
                  if (!event.target.value) setDueTime('');
                }}
              />
            </label>
            <label className="modal-field">
              <span>Time (optional)</span>
              <input
                type="time"
                value={dueTime}
                disabled={!dueDate}
                onChange={(event) => setDueTime(event.target.value)}
              />
            </label>
            <label className="modal-field">
              <span>Priority</span>
              <select
                value={priority}
                onChange={(event) => setPriority(event.target.value as Priority)}
              >
                <option value="low">Low</option>
                <option value="normal">Normal</option>
                <option value="high">High</option>
              </select>
            </label>
            <label className="modal-field">
              <span>Category</span>
              <select value={category} onChange={(event) => setCategory(event.target.value)}>
                {categoryOptions.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {error && (
            <p className="modal-error" role="alert">
              {error}
            </p>
          )}

          <PredictionPanel
            draft={{ text, priority, category, dueDate }}
            onUseDeadline={(date) => {
              setDueDate(date);
              setDueTime('');
            }}
          />

          <footer className="modal-foot">
            {isEdit && todo && onDelete && (
              <button
                type="button"
                className="link-btn danger-link"
                onClick={() => {
                  onDelete(todo.id);
                  onClose();
                }}
              >
                <IconTrash /> Delete task
              </button>
            )}
            <div className="modal-foot-right">
              <button type="button" className="btn-ghost" onClick={onClose}>
                Cancel
              </button>
              <button type="submit" className="btn-primary" disabled={!text.trim() || submitting}>
                {submitting ? 'Saving…' : isEdit ? 'Save changes' : 'Create task'}
              </button>
            </div>
          </footer>
        </form>
      </div>
    </div>
  );
}
