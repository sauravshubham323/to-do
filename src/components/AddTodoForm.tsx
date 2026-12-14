import { useState, type FormEvent } from 'react';
import { CATEGORY_OPTIONS, DEFAULT_CATEGORY } from '../constants';
import type { NewTodo, Priority } from '../types';
import { IconPlus, IconSparkles } from './icons';
import { PredictionPanel } from './PredictionPanel';

interface Props {
  onAdd: (input: NewTodo) => Promise<void> | void;
  placeholder?: string;
  defaultPriority?: Priority;
  defaultCategory?: string;
}

export function AddTodoForm({
  onAdd,
  placeholder = 'What needs to be done?',
  defaultPriority = 'normal',
  defaultCategory = DEFAULT_CATEGORY,
}: Props) {
  const [text, setText] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [dueTime, setDueTime] = useState('');
  const [priority, setPriority] = useState<Priority>(defaultPriority);
  const [category, setCategory] = useState<string>(defaultCategory);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = text.trim();
    if (!value || submitting) return;

    setSubmitting(true);
    try {
      await onAdd({
        text: value,
        dueDate,
        dueTime: dueDate ? dueTime : '',
        priority,
        category,
      });
      setText('');
      setDueDate('');
      setDueTime('');
      setPriority(defaultPriority);
      setCategory(defaultCategory);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="add-wrap">
      <form className="add-card" onSubmit={handleSubmit} autoComplete="off">
        <div className="add-head">
          <span className="add-title">
            <IconSparkles /> Quick add
          </span>
          <span className="add-hint">Press Enter to create · ML forecast updates as you type</span>
        </div>
        <div className="add-main">
          <input
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder={placeholder}
            maxLength={200}
            aria-label="New task"
          />
          <button type="submit" className="add-btn" disabled={!text.trim() || submitting}>
            <IconPlus />
            <span>{submitting ? 'Adding…' : 'Add task'}</span>
          </button>
        </div>

        <div className="add-details">
          <label className="field">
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
          <label className="field">
            <span>Time (optional)</span>
            <input
              type="time"
              value={dueTime}
              disabled={!dueDate}
              onChange={(event) => setDueTime(event.target.value)}
            />
          </label>
          <label className="field">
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
          <label className="field">
            <span>Category</span>
            <select value={category} onChange={(event) => setCategory(event.target.value)}>
              {CATEGORY_OPTIONS.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </label>
        </div>
      </form>

      <PredictionPanel
        draft={{ text, priority, category, dueDate }}
        onUseDeadline={(date) => {
          setDueDate(date);
          setDueTime('');
        }}
      />
    </div>
  );
}
