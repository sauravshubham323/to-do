import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { TodoUpdater } from '../App';
import { RISK_LABELS } from '../constants';
import { formatDueLabel, isOverdue, todayISO } from '../date';
import { effectiveProgress, partsProgress } from '../progress';
import type { RiskLevel, Todo } from '../types';
import { IconStar, IconSliders } from './icons';
import { TaskDetails } from './TaskDetails';

interface Props {
  todo: Todo;
  onUpdate: (id: string, updater: TodoUpdater) => void;
  onDelete: (id: string) => void;
  currentUserEmail: string;
  showCreator?: boolean;
  risk?: RiskLevel | null;
  riskPercent?: number | null;
  onOpen?: (todo: Todo) => void;
}

const EDIT_ICON = (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M12 20h9" />
    <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
  </svg>
);

const TRASH_ICON = (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M3 6h18" />
    <path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2" />
    <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
    <path d="M10 11v6M14 11v6" />
  </svg>
);

const CHEVRON_ICON = (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="m6 9 6 6 6-6" />
  </svg>
);

export function TodoItem({
  todo,
  onUpdate,
  onDelete,
  currentUserEmail,
  showCreator = false,
  risk = null,
  riskPercent = null,
  onOpen,
}: Props) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(todo.text);
  const [expanded, setExpanded] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const finished = useRef(false);

  useEffect(() => {
    setDraft(todo.text);
  }, [todo.text]);

  useEffect(() => {
    if (editing) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [editing]);

  function startEditing() {
    finished.current = false;
    setDraft(todo.text);
    setEditing(true);
  }

  function commit() {
    if (finished.current) return;
    finished.current = true;
    const value = draft.trim();
    setEditing(false);
    if (value && value !== todo.text) {
      onUpdate(todo.id, () => ({ text: value }));
    } else {
      setDraft(todo.text);
    }
  }

  function cancel() {
    if (finished.current) return;
    finished.current = true;
    setDraft(todo.text);
    setEditing(false);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter') {
      event.preventDefault();
      commit();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      cancel();
    }
  }

  const overdue = isOverdue(todo);
  const dueToday = !todo.done && todo.dueDate === todayISO();
  const progress = effectiveProgress(todo);
  const parts = partsProgress(todo);
  const doneParts = todo.subtasks.filter((part) => part.done).length;
  const showMeta =
    Boolean(todo.category) ||
    todo.priority !== 'normal' ||
    Boolean(todo.dueDate) ||
    progress !== null ||
    todo.notes.length > 0 ||
    Boolean(todo.starred) ||
    Boolean(risk) ||
    (showCreator && Boolean(todo.createdByEmail));

  return (
    <li
      className={`task${todo.done ? ' done' : ''}${expanded ? ' expanded' : ''}`}
      data-priority={todo.priority}
    >
      <label className="check">
        <input
          type="checkbox"
          checked={todo.done}
          onChange={() => onUpdate(todo.id, (current) => ({ done: !current.done }))}
          aria-label={`${todo.done ? 'Mark as not done: ' : 'Mark as done: '}${todo.text}`}
        />
        <span className="check-mark" />
      </label>

      <div className="task-body">
        {editing ? (
          <input
            ref={inputRef}
            className="edit-input"
            value={draft}
            maxLength={200}
            aria-label="Edit task text"
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={handleKeyDown}
            onBlur={commit}
          />
        ) : (
          <div className="task-text" title="Double-click to edit" onDoubleClick={startEditing}>
            {todo.text}
          </div>
        )}

        {showMeta && (
          <div className="task-meta">
            {todo.category && <span className="badge category">{todo.category}</span>}
            {todo.priority !== 'normal' && (
              <span className={`badge ${todo.priority}`}>
                {todo.priority === 'high' ? 'High' : 'Low'}
              </span>
            )}
            {risk && (
              <span
                className={`risk-badge ${risk}`}
                title="Delay risk predicted by the ML model"
              >
                {RISK_LABELS[risk] ?? risk}
                {riskPercent !== null ? ` · ${riskPercent.toFixed(0)}%` : ''}
              </span>
            )}
            {todo.dueDate && (
              <span
                className={`badge due${overdue ? ' overdue' : ''}${dueToday ? ' today' : ''}`}
                title={`Due ${todo.dueDate}${todo.dueTime ? ` at ${todo.dueTime}` : ''}`}
              >
                {formatDueLabel(todo)}
              </span>
            )}
            {progress !== null && (
              <span className={`badge progress${progress === 100 ? ' full' : ''}`}>
                {progress}%{parts !== null ? ` · ${doneParts}/${todo.subtasks.length} parts` : ''}
              </span>
            )}
            {todo.notes.length > 0 && (
              <span className="badge notes" title={`${todo.notes.length} progress note${todo.notes.length === 1 ? '' : 's'}`}>
                {todo.notes.length} note{todo.notes.length === 1 ? '' : 's'}
              </span>
            )}
            {showCreator && todo.createdByEmail && (
              <span
                className="badge creator"
                title={`Added by ${todo.createdByEmail}`}
              >
                {todo.createdByEmail === currentUserEmail
                  ? 'Added by you'
                  : `By ${todo.createdByEmail}`}
              </span>
            )}
          </div>
        )}

        {progress !== null && (
          <div
            className="task-progress"
            role="img"
            aria-label={`${progress}% complete`}
            title={`${progress}% complete`}
          >
            <i style={{ width: `${progress}%` }} />
          </div>
        )}

        {expanded && <TaskDetails todo={todo} onUpdate={onUpdate} />}
      </div>

      <div className="task-actions">
        <button
          type="button"
          className={`icon-btn star-btn${todo.starred ? ' active' : ''}`}
          title={todo.starred ? 'Remove from Important' : 'Mark as important'}
          aria-label={todo.starred ? `Unstar ${todo.text}` : `Star ${todo.text}`}
          aria-pressed={Boolean(todo.starred)}
          onClick={() => onUpdate(todo.id, (current) => ({ starred: !current.starred }))}
        >
          <IconStar />
        </button>
        {onOpen && (
          <button
            type="button"
            className="icon-btn open-btn"
            title="Open task editor"
            aria-label={`Open editor for ${todo.text}`}
            onClick={() => onOpen(todo)}
          >
            <IconSliders />
          </button>
        )}
        <button
          type="button"
          className="icon-btn toggle"
          title={expanded ? 'Hide parts and notes' : 'Break down, progress and notes'}
          aria-label={`${expanded ? 'Hide' : 'Show'} details for ${todo.text}`}
          aria-expanded={expanded}
          onClick={() => setExpanded((value) => !value)}
        >
          {CHEVRON_ICON}
        </button>
        <button
          type="button"
          className="icon-btn"
          title="Edit task"
          aria-label={`Edit: ${todo.text}`}
          onClick={startEditing}
        >
          {EDIT_ICON}
        </button>
        <button
          type="button"
          className="icon-btn danger"
          title="Delete task"
          aria-label={`Delete: ${todo.text}`}
          onClick={() => onDelete(todo.id)}
        >
          {TRASH_ICON}
        </button>
      </div>
    </li>
  );
}
