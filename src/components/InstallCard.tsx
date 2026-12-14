import { useState } from 'react';
import { promptInstall, useInstallState } from '../install';
import { IconDownload, IconCheckCircle } from './icons';

const STEPS: Record<'android' | 'ios' | 'desktop', string[]> = {
  android: [
    'Open this site in Chrome.',
    'Tap the ⋮ menu, then “Add to Home screen”.',
    'Confirm — My To-Do opens full screen from your launcher.',
  ],
  ios: [
    'Open this site in Safari.',
    'Tap the Share button, then “Add to Home Screen”.',
    'Confirm — My To-Do opens full screen from your Home Screen.',
  ],
  desktop: [
    'Open this site in Chrome or Edge.',
    'Click the install icon in the address bar (or the ⋮ menu → “Install My To-Do”).',
    'Confirm — My To-Do opens in its own window.',
  ],
};

export function InstallCard() {
  const { installed, canPrompt, platform } = useInstallState();
  const [message, setMessage] = useState('');

  async function install() {
    const result = await promptInstall();
    if (result === 'dismissed') setMessage('Install dismissed — you can try again any time.');
    if (result === 'unavailable') {
      setMessage('Your browser is finishing setup. Try again in a moment.');
    }
    if (result === 'accepted') setMessage('');
  }

  return (
    <article className="card settings-card">
      <header className="card-head">
        <div>
          <h2>App</h2>
          <p>Install My To-Do for a full-screen, launcher-icon experience.</p>
        </div>
      </header>

      {installed ? (
        <div className="settings-row">
          <span className="settings-row-copy">
            <strong>Installed</strong>
            <small>You're running My To-Do as an app on this device.</small>
          </span>
          <span className="settings-badge">
            <IconCheckCircle /> Active
          </span>
        </div>
      ) : canPrompt ? (
        <button type="button" className="settings-action" onClick={install}>
          <IconDownload />
          <span>
            <strong>Install app</strong>
            <small>Adds an icon to your device — no store needed.</small>
          </span>
        </button>
      ) : (
        <div className="install-help">
          <ol>
            {STEPS[platform].map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
          <p className="install-note">
            Already installed? Open it from your {platform === 'desktop' ? 'applications menu' : 'home screen'} —
            the browser can't trigger the prompt twice.
          </p>
        </div>
      )}

      {message ? (
        <p className="install-message" role="status">
          {message}
        </p>
      ) : null}
    </article>
  );
}
