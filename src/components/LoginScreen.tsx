import { useState } from 'react';
import { ArrowRight, Eye, EyeOff, Lock, ShieldCheck, User } from 'lucide-react';
import { apiFetch, setAuthToken } from '../lib/apiClient';
import { ActiveSession } from '../types';

interface AuthResponse {
  token: string;
  user: {
    uid: string;
    name: string;
    isSuperAdmin: boolean;
    isAdmin: boolean;
    fullAccess: boolean;
    sales: boolean;
    designer: boolean;
    drafting: boolean;
    draftAdmin: boolean;
    canDeleteInquiries: boolean;
  };
}

export function LoginScreen({
  companyName,
  needsAdminSetup,
  onAuthenticated,
  onAdminSetupComplete,
}: {
  companyName: string;
  needsAdminSetup: boolean;
  onAuthenticated: (session: ActiveSession) => void;
  onAdminSetupComplete: () => void;
}) {
  const [userId, setUserId] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);

  // First-run Admin Setup state (when ADMIN_PASSCODE secret is unset)
  const [setupPw, setSetupPw] = useState('');
  const [setupConfirm, setSetupConfirm] = useState('');
  const [showSetupForm, setShowSetupForm] = useState(needsAdminSetup);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  function toActiveSession(u: AuthResponse['user']): ActiveSession {
    return {
      uid: u.uid,
      email: '',
      name: u.name,
      isSuperAdmin: u.isSuperAdmin,
      isAdmin: u.isAdmin,
      fullAccess: u.fullAccess,
      sales: u.sales,
      designer: u.designer,
      drafting: u.drafting,
      draftAdmin: u.draftAdmin,
      canDeleteInquiries: u.canDeleteInquiries,
      authorized: true,
      disabled: false,
    };
  }

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch<AuthResponse>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ userId: userId.trim(), password }),
      });
      setAuthToken(res.token);
      onAuthenticated(toActiveSession(res.user));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Login failed.';
      setError(msg);
      if (msg.toLowerCase().includes('first-run admin setup')) {
        setShowSetupForm(true);
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleAdminSetup(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (setupPw.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    if (setupPw !== setupConfirm) {
      setError('Passwords do not match.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch<AuthResponse>('/api/auth/setup-admin', {
        method: 'POST',
        body: JSON.stringify({ password: setupPw, confirmPassword: setupConfirm }),
      });
      setAuthToken(res.token);
      onAdminSetupComplete();
      onAuthenticated(toActiveSession(res.user));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Setup failed.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen w-full relative flex flex-col items-center justify-center p-6 overflow-hidden bg-slate-950">
      <img
        src="/src/assets/images/login_interior_bg_1797848457013.jpg"
        alt="Ottimo Disegni architectural studio"
        referrerPolicy="no-referrer"
        className="absolute inset-0 w-full h-full object-cover object-center"
      />
      <div className="absolute inset-0 bg-gradient-to-br from-slate-950/75 via-indigo-950/65 to-violet-950/75" />

      <div className="relative z-10 w-full max-w-md rounded-2xl bg-slate-900/75 backdrop-blur-md border border-white/15 p-8 shadow-2xl">
        <div className="text-center mb-6">
          <div
            className="w-16 h-16 mx-auto mb-3.5 rounded-full flex items-center justify-center text-white text-2xl font-bold border border-white/30 shadow-lg"
            style={{
              fontFamily: 'var(--font-display)',
              background: 'linear-gradient(135deg, #2563eb 0%, #6d28d9 100%)',
            }}
          >
            OD
          </div>
          <h1
            className="text-2xl font-bold text-white tracking-tight"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            {companyName}
          </h1>
          <p className="text-sm text-indigo-200 mt-1">
            Inquiry to Production Management Portal
          </p>
        </div>

        {showSetupForm || needsAdminSetup ? (
          <form onSubmit={handleAdminSetup} className="space-y-4">
            <div className="rounded-xl bg-indigo-500/15 border border-indigo-400/30 p-3.5 text-indigo-100 flex items-start gap-2.5">
              <ShieldCheck className="w-5 h-5 text-indigo-300 shrink-0 mt-0.5" />
              <div className="text-xs leading-relaxed">
                <p className="font-bold text-white mb-0.5">First-Time Admin Setup</p>
                <p>
                  Choose the password for the <span className="font-mono font-bold text-white">admin</span> account.
                  This locks automatically once saved.
                </p>
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-indigo-200 mb-1.5">
                Admin User ID
              </label>
              <input
                type="text"
                value="admin"
                disabled
                className="w-full h-10 px-3.5 rounded-lg bg-white/10 border border-white/15 text-white/80 text-sm font-mono"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-indigo-200 mb-1.5">
                Set Admin Password *
              </label>
              <div className="relative">
                <input
                  type={showPw ? 'text' : 'password'}
                  required
                  value={setupPw}
                  onChange={(e) => setSetupPw(e.target.value)}
                  placeholder="Enter admin password (min 6 chars)"
                  className="w-full h-10 pl-3.5 pr-10 rounded-lg bg-white/10 border border-white/20 text-white placeholder-slate-400 text-sm focus:outline-none focus:border-violet-400"
                />
                <button
                  type="button"
                  onClick={() => setShowPw((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-300 hover:text-white cursor-pointer"
                  aria-label="Toggle password visibility"
                >
                  {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-indigo-200 mb-1.5">
                Confirm Admin Password *
              </label>
              <input
                type={showPw ? 'text' : 'password'}
                required
                value={setupConfirm}
                onChange={(e) => setSetupConfirm(e.target.value)}
                placeholder="Re-enter admin password"
                className="w-full h-10 px-3.5 rounded-lg bg-white/10 border border-white/20 text-white placeholder-slate-400 text-sm focus:outline-none focus:border-violet-400"
              />
            </div>

            {error && (
              <div className="rounded-lg bg-red-500/20 border border-red-400/40 px-3.5 py-2 text-xs font-medium text-red-100">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full flex items-center justify-center gap-2 py-2.5 px-5 rounded-lg text-sm font-semibold text-white shadow-lg transition-all cursor-pointer disabled:opacity-60 hover:brightness-110"
              style={{
                background: 'linear-gradient(135deg, #2563eb 0%, #6d28d9 100%)',
              }}
            >
              <span>{loading ? 'Saving...' : 'Save Admin Password & Sign In'}</span>
              {!loading && <ArrowRight className="w-4 h-4" />}
            </button>
          </form>
        ) : (
          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-indigo-200 mb-1.5">
                User ID
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  required
                  autoComplete="username"
                  value={userId}
                  onChange={(e) => setUserId(e.target.value)}
                  placeholder="Enter User ID (e.g. admin or Tannu)"
                  className="w-full h-10 pl-9 pr-3.5 rounded-lg bg-white/10 border border-white/20 text-white placeholder-slate-400 text-sm focus:outline-none focus:border-violet-400"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-indigo-200 mb-1.5">
                Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type={showPw ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full h-10 pl-9 pr-10 rounded-lg bg-white/10 border border-white/20 text-white placeholder-slate-400 text-sm focus:outline-none focus:border-violet-400"
                />
                <button
                  type="button"
                  onClick={() => setShowPw((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-300 hover:text-white cursor-pointer"
                  aria-label="Toggle password visibility"
                >
                  {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {error && (
              <div className="rounded-lg bg-red-500/20 border border-red-400/40 px-3.5 py-2 text-xs font-medium text-red-100">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full flex items-center justify-center gap-2 py-3 px-5 rounded-lg text-sm font-semibold text-white shadow-lg transition-all cursor-pointer disabled:opacity-60 hover:brightness-110"
              style={{
                background: 'linear-gradient(135deg, #2563eb 0%, #6d28d9 100%)',
              }}
            >
              <span>{loading ? 'Signing in...' : 'Sign In'}</span>
              {!loading && <ArrowRight className="w-4 h-4" />}
            </button>

            <div className="flex items-center justify-center gap-2 text-[11px] text-indigo-200/80 pt-1">
              <span>Inquiry</span>
              <span aria-hidden="true">·</span>
              <span>Design</span>
              <span aria-hidden="true">·</span>
              <span>Drafting</span>
              <span aria-hidden="true">·</span>
              <span>Production</span>
            </div>
          </form>
        )}
      </div>

      <p className="relative z-10 mt-6 text-xs text-slate-300/80">
        © {new Date().getFullYear()} {companyName}
      </p>
    </div>
  );
}
