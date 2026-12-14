import { useEffect, useRef } from 'react';
import { IconAlert, IconX } from './icons';

export interface ConfirmRequest {
  title: string;
  body: string;
  confirmLabel: string;
  tone?: 'danger' | 'primary';
  onConfirm: () => void;
}

interface Props {
  request: ConfirmRequest;
  onCancel: () => void;
}

export function ConfirmDialog({ request, onCancel }: Props) {
  const confirmRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    confirmRef.current?.focus();

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCancel();
      }
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onCancel]);

  return (
    <div className="modal-backdrop" onMouseDown={onCancel}>
      <div
        className="modal confirm-modal"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
        aria-describedby="confirm-body"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="modal-head">
          <div className="confirm-head">
            <span className={`confirm-icon ${request.tone ?? 'danger'}`} aria-hidden="true">
              <IconAlert />
            </span>
            <div>
              <p className="eyebrow">Please confirm</p>
              <h2 id="confirm-title">{request.title}</h2>
            </div>
          </div>
          <button type="button" className="icon-btn" aria-label="Close dialog" onClick={onCancel}>
            <IconX />
          </button>
        </header>

        <p className="confirm-body" id="confirm-body">
          {request.body}
        </p>

        <footer className="modal-foot">
          <div className="modal-foot-right">
            <button type="button" className="btn-ghost" onClick={onCancel}>
              Cancel
            </button>
            <button
              ref={confirmRef}
              type="button"
              className={`btn-primary${request.tone === 'danger' ? ' btn-danger' : ''}`}
              onClick={() => {
                onCancel();
                request.onConfirm();
              }}
            >
              {request.confirmLabel}
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
