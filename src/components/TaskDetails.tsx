import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { TodoUpdater } from '../App';
import { CATEGORY_OPTIONS, DEFAULT_CATEGORY } from '../constants';
import { formatDueLabel, formatWhen } from '../date';
import { effectiveProgress, partsProgress, progressSource } from '../progress';
import type { Priority, ProgressNote, Todo } from '../types';
import { PredictionPanel } from './PredictionPanel';

interface Props {
  todo: Todo;
  onUpdate: (id: string, updater: TodoUpdater) => void;
}

function newId(): string {
  return typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export function TaskDetails({ todo, onUpdate }: Props) {
  const [partText, setPartText] = useState('');
  const [noteText, setNoteText] = useState('');
  const [slider, setSlider] = useState(effectiveProgress(todo) ?? 0);
  // Only write a manual % when the user actually moved the slider, so merely
  // focusing it never turns an auto-calculated value into an override.
  const sliderDirty = useRef(false);

  useEffect(() => {
    sliderDirty.current = false;
    setSlider(effectiveProgress(todo) ?? 0);
  }, [todo.progress, todo.subtasks]);

  const doneParts = todo.subtasks.filter((part) => part.done).length;
  const parts = partsProgress(todo);
  const progress = effectiveProgress(todo) ?? 0;
  const source = progressSource(todo);

  function addPart(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = partText.trim();
    if (!value) return;
    const part = { id: newId(), text: value.slice(0, 200), done: false };
    onUpdate(todo.id, (current) => ({ subtasks: [...current.subtasks, part] }));
    setPartText('');
  }

  function togglePart(id: string) {
    onUpdate(todo.id, (current) => ({
      subtasks: current.subtasks.map((part) =>
        part.id === id ? { ...part, done: !part.done } : part,
      ),
    }));
  }

  function removePart(id: string) {
    onUpdate(todo.id, (current) => ({
      subtasks: current.subtasks.filter((part) => part.id !== id),
    }));
  }

  function commitProgress(value: number) {
    if (!sliderDirty.current) return;
    sliderDirty.current = false;
    onUpdate(todo.id, () => ({ progress: value }));
  }

  function addNote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = noteText.trim();
    if (!value) return;
    onUpdate(todo.id, (current) => {
      const note: ProgressNote = {
        id: newId(),
        text: value.slice(0, 1000),
        createdAt: Date.now(),
        progress: effectiveProgress(current),
      };
      return { notes: [note, ...current.notes] };
    });
    setNoteText('');
  }

  function removeNote(id: string) {
    onUpdate(todo.id, (current) => ({
      notes: current.notes.filter((note) => note.id !== id),
    }));
  }

  return (
    <div className="details">
      {todo.done && todo.completedAt !== null && (
        <p className="details-completed">✓ Completed {formatWhen(todo.completedAt)}</p>
      )}

      <section className="details-section">
        <div className="details-head">
          <h3>Deadline</h3>
          <span className="details-count">{todo.dueDate ? formatDueLabel(todo) : 'None'}</span>
        </div>

        <div className="deadline-edit">
          <input
            type="date"
            value={todo.dueDate}
            aria-label="Deadline date"
            onChange={(event) => {
              const value = event.target.value;
              onUpdate(todo.id, (current) => ({
                dueDate: value,
                dueTime: value ? current.dueTime : '',
              }));
            }}
          />
          <input
            type="time"
            value={todo.dueTime}
            disabled={!todo.dueDate}
            aria-label="Deadline time (optional)"
            onChange={(event) => {
              const value = event.target.value;
              onUpdate(todo.id, () => ({ dueTime: value }));
            }}
          />
          {todo.dueDate && (
            <button
              type="button"
              className="link-btn"
              onClick={() => onUpdate(todo.id, () => ({ dueDate: '', dueTime: '' }))}
            >
              Clear
            </button>
          )}
        </div>
      </section>

      <section className="details-section">
        <div className="details-head">
          <h3>Planning</h3>
          <span className="details-count">Model inputs</span>
        </div>

        <div className="planning-edit">
          <label className="field">
            <span>Priority</span>
            <select
              value={todo.priority}
              onChange={(event) => {
                const value = event.target.value as Priority;
                onUpdate(todo.id, () => ({ priority: value }));
              }}
            >
              <option value="low">Low</option>
              <option value="normal">Normal</option>
              <option value="high">High</option>
            </select>
          </label>
          <label className="field">
            <span>Category</span>
            <select
              value={todo.category || DEFAULT_CATEGORY}
              onChange={(event) => {
                const value = event.target.value;
                onUpdate(todo.id, () => ({ category: value }));
              }}
            >
              {CATEGORY_OPTIONS.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </label>
        </div>

        <PredictionPanel
          draft={{
            text: todo.text,
            priority: todo.priority,
            category: todo.category || DEFAULT_CATEGORY,
            dueDate: todo.dueDate,
          }}
          onUseDeadline={(date) => {
            onUpdate(todo.id, (current) => ({
              dueDate: date,
              dueTime: current.dueDate === date ? current.dueTime : '',
            }));
          }}
        />
      </section>

      <section className="details-section">
        <div className="details-head">
          <h3>Break it down</h3>
          <span className="details-count">
            {todo.subtasks.length > 0 ? `${doneParts}/${todo.subtasks.length} parts` : 'No parts yet'}
          </span>
        </div>

        {todo.subtasks.length > 0 && (
          <ul className="parts">
            {todo.subtasks.map((part) => (
              <li key={part.id} className={`part${part.done ? ' done' : ''}`}>
                <label className="check check-sm">
                  <input
                    type="checkbox"
                    checked={part.done}
                    onChange={() => togglePart(part.id)}
                    aria-label={`${part.done ? 'Mark as not done: ' : 'Mark as done: '}${part.text}`}
                  />
                  <span className="check-mark" />
                </label>
                <span className="part-text">{part.text}</span>
                <button
                  type="button"
                  className="icon-btn danger"
                  title="Remove part"
                  aria-label={`Remove part: ${part.text}`}
                  onClick={() => removePart(part.id)}
                >
                  ✕
                </button>
              </li>
            ))}
          </ul>
        )}

        <form className="part-add" onSubmit={addPart}>
          <input
            value={partText}
            onChange={(event) => setPartText(event.target.value)}
            placeholder="Add a part, e.g. Draft the outline"
            maxLength={200}
            aria-label="New part"
          />
          <button type="submit" className="mini-btn" disabled={!partText.trim()}>
            Add part
          </button>
        </form>
      </section>

      <section className="details-section">
        <div className="details-head">
          <h3>Progress</h3>
          <span className="details-count">{progress}%</span>
        </div>

        <div className="meter" role="img" aria-label={`${progress}% complete`}>
          <i style={{ width: `${progress}%` }} />
        </div>

        <div className="progress-controls">
          <input
            type="range"
            min={0}
            max={100}
            step={1}
            value={slider}
            aria-label="Set progress manually"
            onChange={(event) => {
              sliderDirty.current = true;
              setSlider(Number(event.target.value));
            }}
            onPointerUp={(event) => commitProgress(Number(event.currentTarget.value))}
            onKeyUp={(event) => commitProgress(Number(event.currentTarget.value))}
            onBlur={(event) => commitProgress(Number(event.currentTarget.value))}
          />
          {todo.progress !== null && (
            <button
              type="button"
              className="link-btn"
              onClick={() => onUpdate(todo.id, () => ({ progress: null }))}
            >
              Use parts
            </button>
          )}
        </div>

        <p className="details-hint">
          {source === 'manual'
            ? 'Set by hand.'
            : source === 'parts'
              ? `Calculated from your parts${parts !== null ? ` (${parts}%)` : ''}.`
              : 'No parts yet — drag the slider to set it by hand.'}
        </p>
      </section>

      <section className="details-section">
        <div className="details-head">
          <h3>Progress notes</h3>
          <span className="details-count">{todo.notes.length}</span>
        </div>

        {todo.notes.length > 0 && (
          <ul className="notes">
            {todo.notes.map((note) => (
              <li key={note.id} className="note">
                <div className="note-head">
                  <span className="note-time">{formatWhen(note.createdAt)}</span>
                  {note.progress !== null && <span className="badge progress">{note.progress}%</span>}
                  <button
                    type="button"
                    className="icon-btn danger note-remove"
                    title="Delete note"
                    aria-label="Delete note"
                    onClick={() => removeNote(note.id)}
                  >
                    ✕
                  </button>
                </div>
                <p className="note-text">{note.text}</p>
              </li>
            ))}
          </ul>
        )}

        <form className="note-add" onSubmit={addNote}>
          <input
            value={noteText}
            onChange={(event) => setNoteText(event.target.value)}
            placeholder="What did you get done? e.g. Finished the intro section"
            maxLength={1000}
            aria-label="New progress note"
          />
          <button type="submit" className="mini-btn" disabled={!noteText.trim()}>
            Add note
          </button>
        </form>
        <p className="details-hint">Notes are stamped with your current progress.</p>
      </section>
    </div>
  );
}
