import { useEffect, useRef, useState } from 'react';
import { ApiError, api } from '../api';
import { RISK_LABELS } from '../constants';
import type { MlDraft, TaskAnalysis } from '../types';

interface Props {
  draft: MlDraft;
  onUseDeadline: (date: string) => void;
  showIdle?: boolean;
  compact?: boolean;
}

type State = 'idle' | 'loading' | 'ready' | 'error';

function formatDay(iso: string): string {
  if (!iso) return '—';
  const date = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function PredictionPanel({ draft, onUseDeadline, showIdle = false, compact = false }: Props) {
  const [analysis, setAnalysis] = useState<TaskAnalysis | null>(null);
  const [state, setState] = useState<State>('idle');
  const [error, setError] = useState('');
  const [slow, setSlow] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const abortRef = useRef<AbortController | null>(null);
  // After the user accepts the recommended deadline, keep the forecast that
  // produced it. Changing any other field (or the deadline by hand) clears this.
  const frozenSignature = useRef<string | null>(null);

  const text = draft.text.trim();
  const signature = `${text}|${draft.priority}|${draft.category}|${draft.dueDate}`;

  useEffect(() => {
    abortRef.current?.abort();
    if (text.length < 3) {
      frozenSignature.current = null;
      setAnalysis(null);
      setState('idle');
      setError('');
      setSlow(false);
      return;
    }

    if (frozenSignature.current === signature) {
      // The only change was the accepted deadline; keep the existing analysis.
      return;
    }
    frozenSignature.current = null;

    const controller = new AbortController();
    abortRef.current = controller;
    setState('loading');
    setError('');
    setSlow(false);

    const slowTimer = window.setTimeout(() => setSlow(true), 4000);
    const debounce = window.setTimeout(async () => {
      try {
        const result = await api.ml.analyze(
          {
            text,
            priority: draft.priority,
            category: draft.category,
            dueDate: draft.dueDate,
          },
          controller.signal,
        );
        if (!controller.signal.aborted) {
          setAnalysis(result);
          setState('ready');
        }
      } catch (err) {
        if (controller.signal.aborted) return;
        setAnalysis(null);
        setState('error');
        setError(
          err instanceof ApiError
            ? err.message
            : 'The ML service is unavailable right now. No estimates were generated.',
        );
      } finally {
        window.clearTimeout(slowTimer);
        setSlow(false);
      }
    }, 650);

    return () => {
      window.clearTimeout(debounce);
      window.clearTimeout(slowTimer);
      controller.abort();
    };
  }, [text, draft.priority, draft.category, draft.dueDate, attempt]);

  if (state === 'idle') {
    if (!showIdle) return null;
    return (
      <div className="ml-card ml-idle">
        <span className="ml-title">ML forecast</span>
        <p className="ml-hint">Start typing a task (3+ characters) to see real model estimates.</p>
      </div>
    );
  }

  if (state === 'loading') {
    return (
      <div className="ml-card ml-loading" role="status" aria-live="polite">
        <span className="ml-spinner" aria-hidden="true" />
        <div>
          <span className="ml-title">Asking the ML model…</span>
          <p className="ml-hint">
            {slow
              ? 'Waking the free Hugging Face Space — cold starts can take up to a minute.'
              : 'Running the delay and duration models.'}
          </p>
        </div>
      </div>
    );
  }

  if (state === 'error' || !analysis) {
    return (
      <div className="ml-card ml-error" role="alert">
        <div className="ml-error-head">
          <span className="ml-title">ML forecast unavailable</span>
          <span className="risk-badge critical">offline</span>
        </div>
        <p className="ml-hint">
          {error || 'The ML service is unavailable right now.'} No estimates are shown when the
          service is offline — your task can still be saved.
        </p>
        <button type="button" className="mini-btn" onClick={() => setAttempt((value) => value + 1)}>
          Try again
        </button>
      </div>
    );
  }

  const { delay, duration, deadline } = analysis;
  const percent = (delay.delay_probability * 100).toFixed(1);
  const riskLabel = RISK_LABELS[delay.risk_level] ?? delay.risk_level;
  const sameDeadline = deadline.recommended_deadline === draft.dueDate;
  const factors = delay.factors.slice(0, compact ? 2 : 3);

  return (
    <div className={`ml-card ml-ready${compact ? ' compact' : ''}`} aria-live="polite">
      <div className="ml-head">
        <span className="ml-title">
          ML forecast <span className="ml-model-tag">model {delay.model_version}</span>
        </span>
        <span className={`risk-badge ${delay.risk_level}`} title={delay.explanation}>
          {riskLabel} · {percent}%
        </span>
      </div>

      <div className="ml-grid">
        <div className="ml-stat">
          <span className="ml-label">Delay probability</span>
          <strong>{percent}%</strong>
          <span className="ml-sub">
            {delay.prediction === 1 ? 'Likely to miss its deadline' : 'Likely to finish on time'}
          </span>
        </div>
        <div className="ml-stat">
          <span className="ml-label">Estimated effort</span>
          <strong>{duration.estimated_duration_days} days</strong>
          <span className="ml-sub">
            80% range {duration.uncertainty_range.low}–{duration.uncertainty_range.high} days
          </span>
        </div>
        <div className="ml-stat">
          <span className="ml-label">Recommended deadline</span>
          <strong>{formatDay(deadline.recommended_deadline)}</strong>
          <span className="ml-sub">{deadline.recommended_buffer_days}-day buffer</span>
        </div>
      </div>

      {factors.length > 0 && (
        <div className="ml-factors" aria-label="Top model factors">
          {factors.map((factor) => (
            <span
              key={factor.feature}
              className={`ml-factor ${factor.direction}`}
              title={factor.detail}
            >
              {factor.label} {factor.direction === 'increases' ? '+' : '−'}
              {Math.abs(factor.impact_points).toFixed(1)} pts
            </span>
          ))}
        </div>
      )}

      <p className="ml-reason">{deadline.recommendation_reason}</p>

      <div className="ml-actions">
        <button
          type="button"
          className="mini-btn"
          onClick={() => {
            frozenSignature.current = `${text}|${draft.priority}|${draft.category}|${deadline.recommended_deadline}`;
            onUseDeadline(deadline.recommended_deadline);
          }}
          disabled={sameDeadline}
        >
          {sameDeadline ? 'Deadline applied' : 'Use recommended deadline'}
        </button>
        <span className="ml-model">
          {delay.model_name} + {duration.model_name} · trained on 5,000 tasks
        </span>
      </div>
    </div>
  );
}
