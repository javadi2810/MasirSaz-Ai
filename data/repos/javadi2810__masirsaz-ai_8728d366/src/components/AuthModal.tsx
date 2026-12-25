'use client';

import { useEffect, useState } from 'react';
import {
  Eye,
  EyeOff,
  Loader2,
  LogIn,
  ShieldCheck,
  UserPlus,
  X,
} from 'lucide-react';
import type { AuthUser, ProjectData } from '@/types';
import { loginAccountApi, registerAccountApi } from '@/lib/authApi';

interface AuthModalProps {
  open: boolean;
  initialMode?: 'login' | 'register';
  currentProjects: ProjectData[];
  onClose: () => void;
  onAuthenticated: (payload: {
    user: AuthUser;
    projects: ProjectData[];
    mode: 'login' | 'register';
  }) => void;
}

export function AuthModal({
  open,
  initialMode = 'register',
  currentProjects,
  onClose,
  onAuthenticated,
}: AuthModalProps) {
  const [mode, setMode] = useState<'login' | 'register'>(initialMode);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [importCurrentProjects, setImportCurrentProjects] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) {
      setMode(initialMode);
      setError('');
    }
  }, [open, initialMode]);

  if (!open) return null;

  const hasMeaningfulProjects = currentProjects.some(
    (p) =>
      p.id !== 'proj_default' ||
      Boolean(p.repoUrl) ||
      Boolean(p.mainGoal?.trim()) ||
      (p.ideaItems?.length || 0) > 0 ||
      (p.roadmap?.phases?.length || 0) > 0
  );

  const resetForm = (nextMode: 'login' | 'register') => {
    setMode(nextMode);
    setError('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setError('لطفاً یک ایمیل معتبر وارد کنید.');
      return;
    }

    if (mode === 'register') {
      if (name.trim().length < 2) {
        setError('نام نمایشی باید حداقل ۲ کاراکتر باشد.');
        return;
      }
      if (password.length < 8) {
        setError('رمز عبور باید حداقل ۸ کاراکتر باشد.');
        return;
      }
      if (password !== confirmPassword) {
        setError('رمز عبور و تکرار آن یکسان نیستند.');
        return;
      }
    } else if (!password) {
      setError('رمز عبور را وارد کنید.');
      return;
    }

    setLoading(true);
    try {
      if (mode === 'register') {
        const res = await registerAccountApi({
          name: name.trim(),
          email: trimmedEmail,
          password,
          initialProjects:
            importCurrentProjects && hasMeaningfulProjects ? currentProjects : undefined,
        });
        onAuthenticated({ user: res.user, projects: res.projects, mode: 'register' });
      } else {
        const res = await loginAccountApi({
          email: trimmedEmail,
          password,
        });
        onAuthenticated({ user: res.user, projects: res.projects, mode: 'login' });
      }
      setPassword('');
      setConfirmPassword('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'عملیات انجام نشد.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label={mode === 'register' ? 'ساخت حساب کاربری' : 'ورود به حساب کاربری'}
    >
      <div className="w-full max-w-md rounded-2xl border border-zinc-200 dark:border-white/[0.1] bg-white dark:bg-[#18181b] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-zinc-200 dark:border-white/[0.08]">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-emerald-500/10 border border-emerald-500/25 flex items-center justify-center text-emerald-600 dark:text-[#00d294]">
              {mode === 'register' ? <UserPlus className="w-4 h-4" /> : <LogIn className="w-4 h-4" />}
            </span>
            <div>
              <h2 className="text-sm font-bold text-zinc-900 dark:text-[#f4f4f5]">
                {mode === 'register' ? 'ساخت حساب کاربری' : 'ورود به حساب کاربری'}
              </h2>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                پروژه‌ها، نقشه‌راه‌ها و ایده‌هایت فقط برای حساب خودت ذخیره می‌شوند.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="بستن"
            className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-white/[0.06] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode toggle */}
        <div className="px-5 pt-4">
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-zinc-100 dark:bg-[#09090b] border border-zinc-200 dark:border-white/[0.06]">
            <button
              type="button"
              onClick={() => resetForm('register')}
              className={`py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                mode === 'register'
                  ? 'bg-white dark:bg-[#18181b] text-emerald-700 dark:text-[#00d294] border border-zinc-200/80 dark:border-[#00d294]/30'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
              }`}
            >
              ثبت‌نام
            </button>
            <button
              type="button"
              onClick={() => resetForm('login')}
              className={`py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                mode === 'login'
                  ? 'bg-white dark:bg-[#18181b] text-emerald-700 dark:text-[#00d294] border border-zinc-200/80 dark:border-[#00d294]/30'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
              }`}
            >
              ورود
            </button>
          </div>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="p-5 space-y-3.5">
          {mode === 'register' && (
            <div className="space-y-1.5">
              <label
                htmlFor="auth-name"
                className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
              >
                نام نمایشی
              </label>
              <input
                id="auth-name"
                type="text"
                autoComplete="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="مثلاً: علی محمدی"
                className="w-full rounded-xl border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#09090b] px-3.5 py-2.5 text-xs text-zinc-900 dark:text-[#f4f4f5] focus:outline-none focus:ring-2 focus:ring-[#00d294]"
              />
            </div>
          )}

          <div className="space-y-1.5">
            <label
              htmlFor="auth-email"
              className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
            >
              ایمیل
            </label>
            <input
              id="auth-email"
              dir="ltr"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@example.com"
              className="w-full rounded-xl border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#09090b] px-3.5 py-2.5 text-xs font-mono text-zinc-900 dark:text-[#f4f4f5] focus:outline-none focus:ring-2 focus:ring-[#00d294]"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="auth-password"
              className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
            >
              رمز عبور
            </label>
            <div className="relative">
              <input
                id="auth-password"
                dir="ltr"
                type={showPassword ? 'text' : 'password'}
                autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="حداقل ۸ کاراکتر"
                className="w-full rounded-xl border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#09090b] pl-10 pr-3.5 py-2.5 text-xs font-mono text-zinc-900 dark:text-[#f4f4f5] focus:outline-none focus:ring-2 focus:ring-[#00d294]"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'مخفی کردن رمز عبور' : 'نمایش رمز عبور'}
                className="absolute left-2.5 top-1/2 -translate-y-1/2 p-1 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 cursor-pointer"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {mode === 'register' && (
            <div className="space-y-1.5">
              <label
                htmlFor="auth-confirm-password"
                className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
              >
                تکرار رمز عبور
              </label>
              <input
                id="auth-confirm-password"
                dir="ltr"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="تکرار رمز عبور"
                className="w-full rounded-xl border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#09090b] px-3.5 py-2.5 text-xs font-mono text-zinc-900 dark:text-[#f4f4f5] focus:outline-none focus:ring-2 focus:ring-[#00d294]"
              />
            </div>
          )}

          {mode === 'register' && hasMeaningfulProjects && (
            <label className="flex items-start gap-2 rounded-xl border border-emerald-500/25 bg-emerald-50/60 dark:bg-[#00d294]/10 p-2.5 cursor-pointer text-[11.5px] text-emerald-800 dark:text-emerald-200">
              <input
                type="checkbox"
                checked={importCurrentProjects}
                onChange={(e) => setImportCurrentProjects(e.target.checked)}
                className="mt-0.5 accent-[#00d294]"
              />
              <span>پروژه‌های فعلی این مرورگر هم به حساب جدیدم منتقل شوند.</span>
            </label>
          )}

          {error && (
            <p className="rounded-xl border border-red-300 dark:border-red-900 bg-red-50/80 dark:bg-red-950/30 px-3 py-2 text-xs text-red-700 dark:text-red-300 leading-5">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 dark:bg-[#00d294] hover:opacity-90 disabled:opacity-50 text-white dark:text-[#09090b] text-xs font-bold py-2.5 cursor-pointer transition-opacity"
          >
            {loading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : mode === 'register' ? (
              <UserPlus className="w-4 h-4" />
            ) : (
              <LogIn className="w-4 h-4" />
            )}
            <span>{mode === 'register' ? 'ساخت حساب و ورود' : 'ورود به حساب'}</span>
          </button>

          <p className="flex items-center gap-1.5 text-[11px] text-zinc-500 dark:text-zinc-400 leading-5 pt-1">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-[#00d294] shrink-0" />
            <span>رمز عبور به شکل هش‌شده نگهداری می‌شود و کلیدهای API هر کاربر فقط روی مرورگر خودش می‌ماند.</span>
          </p>
        </form>
      </div>
    </div>
  );
}
