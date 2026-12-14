import type { Filter } from '../types';

interface Props {
  value: Filter;
  onChange: (filter: Filter) => void;
  counts: Record<Filter, number>;
}

const OPTIONS: Array<{ key: Filter; label: string }> = [
  { key: 'all', label: 'All' },
  { key: 'pending', label: 'Pending' },
  { key: 'overdue', label: 'Overdue' },
  { key: 'done', label: 'Done' },
];

export function FilterBar({ value, onChange, counts }: Props) {
  return (
    <div className="filters" role="group" aria-label="Filter tasks">
      {OPTIONS.map(({ key, label }) => (
        <button
          key={key}
          type="button"
          className={`filter${key === 'overdue' && counts.overdue > 0 ? ' has-overdue' : ''}`}
          aria-pressed={value === key}
          onClick={() => onChange(key)}
        >
          {label} <span className="pill">{counts[key]}</span>
        </button>
      ))}
    </div>
  );
}
