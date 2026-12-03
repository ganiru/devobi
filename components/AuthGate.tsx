import React, { useEffect, useState } from 'react';

interface AuthGateProps {
  children: React.ReactNode;
}

type GateState = 'checking' | 'locked' | 'unlocked';

/**
 * AuthGate component
 * A reusable authentication gate for owner-only pages and features.
 *
 * The passphrase itself never reaches the browser: `POST /api/auth/verify`
 * compares it on the server (rate limited) and answers with an httpOnly,
 * signed session cookie, so nothing here can be read from the bundle or
 * bypassed by flipping local state.
 */
export const AuthGate: React.FC<AuthGateProps> = ({ children }) => {
  const [state, setState] = useState<GateState>('checking');
  const [passphrase, setPassphrase] = useState('');
  const [authError, setAuthError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // A live session cookie means no re-entry after a reload or a route change.
  useEffect(() => {
    let cancelled = false;
    fetch('/api/auth/session', { credentials: 'same-origin', cache: 'no-store' })
      .then(res => (res.ok ? res.json() : { authenticated: false }))
      .then(data => {
        if (!cancelled) setState(data?.authenticated ? 'unlocked' : 'locked');
      })
      .catch(() => {
        if (!cancelled) setState('locked');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    setSubmitting(true);
    setAuthError('');

    try {
      const res = await fetch('/api/auth/verify', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passphrase }),
      });

      if (res.ok) {
        setPassphrase('');
        setState('unlocked');
        return;
      }
      if (res.status === 429) {
        setAuthError('Too many attempts. Try again in a few minutes.');
      } else if (res.status === 503) {
        setAuthError('Private access is not configured on the server.');
      } else {
        setAuthError('Incorrect passphrase. Try again.');
      }
    } catch {
      setAuthError('Could not reach the server. Try again.');
    } finally {
      setSubmitting(false);
    }
  };

  if (state === 'unlocked') {
    return <>{children}</>;
  }

  if (state === 'checking') {
    // Same shell as the form so the page does not jump when the check lands.
    return (
      <main className="min-h-screen pt-32 pb-16 px-6 flex items-center justify-center">
        <div className="glass p-10 rounded-lg max-w-md w-full border border-slate-200 dark:border-white/10 shadow-2xl relative z-10">
          <p className="text-slate-600 dark:text-gray-500 text-sm text-center">Checking access…</p>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen pt-32 pb-16 px-6 flex items-center justify-center">
      {/* Background Decorative Elements */}
      <div className="absolute top-0 left-1/2 -translate-x-1/2 w-full h-full pointer-events-none">
        <div className="absolute top-[20%] left-[20%] w-[30%] h-[30%] bg-emerald-500/5 rounded-full blur-[120px]" />
        <div className="absolute bottom-[20%] right-[20%] w-[30%] h-[30%] bg-violet-500/5 rounded-full blur-[120px]" />
      </div>
      <form onSubmit={handleAuth} className="glass p-10 rounded-lg max-w-md w-full border border-slate-200 dark:border-white/10 shadow-2xl relative z-10">
        <div className="w-16 h-16 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 rounded-2xl flex items-center justify-center mx-auto mb-6">
          <svg className="w-8 h-8" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M16.5 10.5V6.75a4.5 4.5 0 10-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 002.25-2.25v-6.75A2.25 2.25 0 0018.75 9.75H6.75A2.25 2.25 0 004.5 12v6.75a2.25 2.25 0 002.25 2.25z" />
          </svg>
        </div>
        <h2 className="text-2xl font-bold text-center text-slate-900 dark:text-white mb-2">Private Access</h2>
        <p className="text-slate-600 dark:text-gray-500 text-sm text-center mb-8">Enter the passphrase to continue</p>

        <div className="space-y-4">
          <input
            id="authgate-passphrase"
            type="password"
            value={passphrase}
            onChange={e => setPassphrase(e.target.value)}
            placeholder="Passphrase"
            autoComplete="current-password"
            autoFocus
            className="w-full bg-white dark:bg-black border border-slate-200 dark:border-white/10 p-4 rounded-none focus:border-emerald-500 outline-none transition-all text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-gray-600"
          />
          {authError && (
            <p className="text-red-500 dark:text-red-400 text-sm text-center animate-pulse">{authError}</p>
          )}
          <button
            type="submit"
            disabled={submitting}
            className="w-full py-4 bg-emerald-400 hover:bg-emerald-300 text-black font-bold rounded transition-all active:scale-[0.98] cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
          >
            {submitting ? 'Unlocking…' : 'Unlock'}
          </button>
        </div>
      </form>
    </main>
  );
};

export default AuthGate;
