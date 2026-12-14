import { useId } from 'react';

interface DonutProps {
  value: number;
  size?: number;
  stroke?: number;
  children?: React.ReactNode;
}

export function Donut({ value, size = 148, stroke = 12, children }: DonutProps) {
  const id = useId().replace(/:/g, '');
  const clamped = Math.max(0, Math.min(100, value));
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - clamped / 100);

  return (
    <div className="donut" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`${clamped}% complete`}>
        <defs>
          <linearGradient id={`donut-${id}`} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="var(--accent)" />
            <stop offset="100%" stopColor="var(--accent-2)" />
          </linearGradient>
        </defs>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="var(--track)"
          strokeWidth={stroke}
        />
        <circle
          className="donut-progress"
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={`url(#donut-${id})`}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      <div className="donut-center">{children}</div>
    </div>
  );
}

export interface BarDatum {
  label: string;
  value: number;
  hint?: string;
}

interface WeekBarsProps {
  data: BarDatum[];
}

export function WeekBars({ data }: WeekBarsProps) {
  const max = Math.max(1, ...data.map((item) => item.value));

  return (
    <div className="week-bars" role="img" aria-label="Completed tasks over the last seven days">
      {data.map((item) => {
        const height = item.value === 0 ? 4 : Math.max(8, Math.round((item.value / max) * 100));
        return (
          <div className="week-bar" key={item.label} title={`${item.label}: ${item.value} completed`}>
            <span className="week-bar-value">{item.value}</span>
            <div className="week-bar-track">
              <i style={{ height: `${height}%` }} />
            </div>
            <span className="week-bar-label">{item.label}</span>
          </div>
        );
      })}
    </div>
  );
}

interface SparklineProps {
  values: number[];
  width?: number;
  height?: number;
}

export function Sparkline({ values, width = 96, height = 34 }: SparklineProps) {
  const id = useId().replace(/:/g, '');
  const max = Math.max(1, ...values);
  const min = Math.min(0, ...values);
  const span = max - min || 1;
  const points = values
    .map((value, index) => {
      const x = values.length === 1 ? width / 2 : (index / (values.length - 1)) * width;
      const y = height - ((value - min) / span) * (height - 4) - 2;
      return `${x.toFixed(2)},${y.toFixed(2)}`;
    })
    .join(' ');

  return (
    <svg
      className="sparkline"
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={`spark-${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.35" />
          <stop offset="100%" stopColor="var(--accent)" stopOpacity="0" />
        </linearGradient>
      </defs>
      {values.length > 1 && (
        <polygon
          points={`0,${height} ${points} ${width},${height}`}
          fill={`url(#spark-${id})`}
        />
      )}
      <polyline
        points={points}
        fill="none"
        stroke="var(--accent)"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

interface PriorityBarsProps {
  counts: { high: number; normal: number; low: number };
}

export function PriorityBars({ counts }: PriorityBarsProps) {
  const total = counts.high + counts.normal + counts.low;
  const rows = [
    { key: 'high', label: 'High priority', value: counts.high },
    { key: 'normal', label: 'Normal', value: counts.normal },
    { key: 'low', label: 'Low priority', value: counts.low },
  ];
  const max = Math.max(1, ...rows.map((row) => row.value));

  return (
    <div className="priority-bars">
      {rows.map((row) => {
        const share = total === 0 ? 0 : Math.round((row.value / total) * 100);
        return (
          <div className="priority-row" key={row.key}>
            <div className="priority-row-head">
              <span className={`priority-dot ${row.key}`} aria-hidden="true" />
              <span>{row.label}</span>
              <strong>{row.value}</strong>
            </div>
            <div className="priority-track">
              <i
                className={row.key}
                style={{ width: `${total === 0 ? 0 : Math.max(3, (row.value / max) * 100)}%` }}
              />
            </div>
            <span className="priority-share">{share}%</span>
          </div>
        );
      })}
    </div>
  );
}
