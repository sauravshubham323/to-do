import { useEffect } from 'react';
import { IconKeyboard, IconX } from './icons';

interface Props {
  onClose: () => void;
}

const GROUPS: Array<{ title: string; rows: Array<[string, string]> }> = [
  {
    title: 'Global',
    rows: [
      ['⌘ / Ctrl + K', 'Focus the search field'],
      ['N', 'Create a new task'],
      ['?', 'Show this shortcut sheet'],
      ['Esc', 'Close a dialog or leave focus mode'],
    ],
  },
  {
    title: 'Jump to',
    rows: [
      ['G then D', 'Dashboard'],
      ['G then T', 'My tasks'],
      ['G then B', 'Board'],
      ['G then C', 'Calendar'],
      ['G then F', 'Focus mode'],
      ['G then S', 'Settings'],
    ],
  },
  {
    title: 'Appearance',
    rows: [['⌘ / Ctrl + J', 'Switch between light and dark']],
  },
];

export function ShortcutsDialog({ onClose }: Props) {
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div
        className="modal shortcuts-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="shortcuts-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="modal-head">
          <div>
            <p className="eyebrow">
              <IconKeyboard /> Keyboard
            </p>
            <h2 id="shortcuts-title">Move faster</h2>
          </div>
          <button type="button" className="icon-btn" aria-label="Close dialog" onClick={onClose}>
            <IconX />
          </button>
        </header>

        <div className="shortcut-groups">
          {GROUPS.map((group) => (
            <section key={group.title}>
              <h3>{group.title}</h3>
              <dl>
                {group.rows.map(([keys, label]) => (
                  <div key={keys}>
                    <dt>
                      <kbd>{keys}</kbd>
                    </dt>
                    <dd>{label}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>

        <footer className="modal-foot">
          <span className="shortcut-hint">Shortcuts are ignored while you type.</span>
          <button type="button" className="btn-primary" onClick={onClose}>
            Done
          </button>
        </footer>
      </div>
    </div>
  );
}
