import { useState, type FormEvent } from 'react';
import {
  MIN_PASSWORD_LENGTH,
  SHARED_ACCOUNT_NOTICE,
  type AuthUser,
} from '@catan/shared';
import { ApiError, loginAccount, signupAccount } from '../lib/api.js';

interface AuthModalProps {
  initialMode?: 'login' | 'signup';
  onSuccess: (user: AuthUser) => void;
  onClose: () => void;
}

export function AuthModal({
  initialMode = 'login',
  onSuccess,
  onClose,
}: AuthModalProps) {
  const [mode, setMode] = useState<'login' | 'signup'>(initialMode);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const user =
        mode === 'login'
          ? await loginAccount(username.trim(), password)
          : await signupAccount(username.trim(), password, displayName);
      onSuccess(user);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Could not complete request. Please try again.');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={mode === 'login' ? 'Sign in' : 'Create account'}
    >
      <div className="w-full max-w-md rounded-2xl border-2 border-slate-300 bg-white p-6 shadow-2xl">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-xl font-extrabold text-slate-900">
            {mode === 'login' ? 'Sign in' : 'Create account'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sign in dialog"
            className="rounded-lg px-2.5 py-1 text-lg font-bold text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          >
            ×
          </button>
        </div>

        <p className="mb-4 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-900">
          {SHARED_ACCOUNT_NOTICE}
        </p>

        <div className="mb-4 grid grid-cols-2 gap-2 rounded-xl bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError(null);
            }}
            className={`rounded-lg py-2 text-sm font-bold ${
              mode === 'login'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Sign in
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('signup');
              setError(null);
            }}
            className={`rounded-lg py-2 text-sm font-bold ${
              mode === 'signup'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Sign up
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          <div>
            <label
              htmlFor="auth-username"
              className="mb-1 block text-xs font-bold uppercase tracking-wide text-slate-600"
            >
              Username
            </label>
            <input
              id="auth-username"
              type="text"
              autoComplete="username"
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="w-full rounded-xl border-2 border-slate-300 px-3 py-2.5 text-sm font-semibold text-slate-900 focus:border-sky-600 focus:outline-none"
              placeholder="e.g. healer"
            />
          </div>

          {mode === 'signup' && (
            <div>
              <label
                htmlFor="auth-displayname"
                className="mb-1 block text-xs font-bold uppercase tracking-wide text-slate-600"
              >
                Display name (optional)
              </label>
              <input
                id="auth-displayname"
                type="text"
                maxLength={32}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full rounded-xl border-2 border-slate-300 px-3 py-2.5 text-sm font-semibold text-slate-900 focus:border-sky-600 focus:outline-none"
                placeholder="Shown on the table and leaderboard"
              />
            </div>
          )}

          <div>
            <label
              htmlFor="auth-password"
              className="mb-1 block text-xs font-bold uppercase tracking-wide text-slate-600"
            >
              Password
            </label>
            <input
              id="auth-password"
              type="password"
              autoComplete={
                mode === 'login' ? 'current-password' : 'new-password'
              }
              required
              minLength={mode === 'signup' ? MIN_PASSWORD_LENGTH : 1}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-xl border-2 border-slate-300 px-3 py-2.5 text-sm font-semibold text-slate-900 focus:border-sky-600 focus:outline-none"
              placeholder={
                mode === 'signup'
                  ? `At least ${MIN_PASSWORD_LENGTH} characters`
                  : 'Your password'
              }
            />
          </div>

          {error && (
            <p
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-bold text-red-700"
            >
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-xl bg-sky-600 py-3 text-sm font-extrabold text-white shadow hover:bg-sky-700 disabled:opacity-60"
          >
            {busy
              ? 'Please wait…'
              : mode === 'login'
                ? 'Sign in'
                : 'Create account'}
          </button>
        </form>
      </div>
    </div>
  );
}
