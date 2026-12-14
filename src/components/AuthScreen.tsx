import { useState, type FormEvent } from 'react';
import { api } from '../api';
import type { Theme } from '../theme';
import type { User } from '../types';
import {
  IconCheck,
  IconCheckCircle,
  IconMoon,
  IconSparkles,
  IconSun,
} from './icons';

interface Props {
  onAuthenticated: (user: User) => void;
  notice?: string;
  theme: Theme;
  onToggleTheme: () => void;
}

type Mode = 'login' | 'register';

const FEATURES = [
  'Real ML forecasts for delay risk and effort',
  'Team workspaces with shared task ownership',
  'Calendar planning, progress notes and parts',
];

export function AuthScreen({ onAuthenticated, notice = '', theme, onToggleTheme }: Props) {
  const [mode, setMode] = useState<Mode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const isRegister = mode === 'register';

  function switchMode(next: Mode) {
    setMode(next);
    setError('');
    setPassword('');
    setConfirm('');
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;

    const value = email.trim();
    if (!value) {
      setError('Enter your email address.');
      return;
    }

    if (isRegister && password.length < 8) {
      setError('Use at least 8 characters for your password.');
      return;
    }

    if (isRegister && password !== confirm) {
      setError('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    setError('');
    try {
      const { user } = isRegister
        ? await api.register(value, password)
        : await api.login(value, password);
      onAuthenticated(user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="auth-shell">
      <button
        type="button"
        className="icon-btn auth-theme"
        onClick={onToggleTheme}
        aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
        title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
      >
        {theme === 'dark' ? <IconSun /> : <IconMoon />}
      </button>

      <section className="auth-brand">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            <IconCheck />
          </span>
          <span className="brand-name">
            My To-Do<span>.</span>
          </span>
        </div>

        <div className="auth-brand-copy">
          <p className="eyebrow">
            <IconSparkles /> Plans that hold up
          </p>
          <h1>Turn a long list into a clear plan.</h1>
          <p>
            Tasks, team workspaces, calendar planning and real ML forecasts — all in one calm,
            focused workspace.
          </p>
          <ul className="auth-features">
            {FEATURES.map((feature) => (
              <li key={feature}>
                <IconCheckCircle /> {feature}
              </li>
            ))}
          </ul>
        </div>

        <p className="auth-brand-foot">Private by default · Your data stays on your server</p>
      </section>

      <section className="auth-panel">
        <div className="auth-card">
          <header className="auth-card-head">
            <p className="eyebrow">{isRegister ? 'Get started' : 'Welcome back'}</p>
            <h2>{isRegister ? 'Create your account' : 'Sign in to your workspace'}</h2>
            <p>
              {isRegister
                ? 'A private space for your tasks, teams and plans.'
                : 'Pick up exactly where you left off.'}
            </p>
          </header>

          {notice && <p className="auth-notice">{notice}</p>}

          <form onSubmit={handleSubmit} noValidate>
            <label className="auth-field">
              <span>Email</span>
              <input
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="you@example.com"
                autoComplete="email"
                autoFocus
                maxLength={254}
                required
              />
            </label>

            <label className="auth-field">
              <span>Password</span>
              <input
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder={isRegister ? 'At least 8 characters' : 'Your password'}
                autoComplete={isRegister ? 'new-password' : 'current-password'}
                maxLength={200}
                required
              />
            </label>

            {isRegister && (
              <label className="auth-field">
                <span>Confirm password</span>
                <input
                  type="password"
                  value={confirm}
                  onChange={(event) => setConfirm(event.target.value)}
                  placeholder="Repeat your password"
                  autoComplete="new-password"
                  maxLength={200}
                  required
                />
              </label>
            )}

            {error && (
              <p className="auth-error" role="alert">
                {error}
              </p>
            )}

            <button type="submit" className="add-btn auth-submit" disabled={submitting}>
              {submitting ? 'Please wait…' : isRegister ? 'Create account' : 'Sign in'}
            </button>
          </form>

          <p className="auth-switch">
            {isRegister ? 'Already have an account? ' : "Don't have an account? "}
            <button
              type="button"
              className="link-btn"
              onClick={() => switchMode(isRegister ? 'login' : 'register')}
            >
              {isRegister ? 'Sign in' : 'Create one'}
            </button>
          </p>
        </div>

        <p className="auth-note">
          Accounts and tasks are stored securely in your workspace database.
        </p>
      </section>
    </main>
  );
}
