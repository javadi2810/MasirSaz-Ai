'use client';

import { useState } from 'react';
import { Github, Sparkles, X } from 'lucide-react';
import { normalizeGitHubRepoUrl } from '@/lib/githubUrl';

interface NewProjectModalProps {
  open: boolean;
  onClose: () => void;
  onCreate: (
    name: string,
    repoUrl: string,
    ideas: string,
    mainGoal?: string,
    scratchTemplate?: 'blank' | 'static-html'
  ) => void;
}

export function NewProjectModal({ open, onClose, onCreate }: NewProjectModalProps) {
  const [mode, setMode] = useState<'blank' | 'github'>('blank');
  const [scratchTemplate, setScratchTemplate] = useState<'blank' | 'static-html'>('static-html');
  const [name, setName] = useState('');
  const [repoUrl, setRepoUrl] = useState('');
  const [mainGoal, setMainGoal] = useState('');
  const [ideas, setIdeas] = useState('');

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const normalizedUrl = mode === 'github' ? normalizeGitHubRepoUrl(repoUrl) : '';
    onCreate(
      name.trim(),
      normalizedUrl,
      ideas.trim(),
      mainGoal.trim(),
      mode === 'blank' ? scratchTemplate : undefined
    );
    setName('');
    setRepoUrl('');
    setMainGoal('');
    setIdeas('');
    setMode('blank');
    setScratchTemplate('static-html');
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-[2px]">
      <div className="absolute inset-0" onClick={onClose} aria-hidden="true" />
      <div className="relative z-10 w-full max-w-lg rounded-2xl bg-white dark:bg-[#18181b] border border-slate-200 dark:border-white/[0.1] p-4 sm:p-6 space-y-4 shadow-2xl">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100">
            ساخت پروژه جدید
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="بستن"
            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-white/[0.06] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Mode switch: Blank standalone vs GitHub repo */}
        <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-zinc-100 dark:bg-[#09090b] border border-zinc-200 dark:border-white/[0.08]">
          <button
            type="button"
            onClick={() => setMode('blank')}
            className={`inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              mode === 'blank'
                ? 'bg-white dark:bg-[#18181b] text-emerald-700 dark:text-[#00d294] shadow-sm'
                : 'text-zinc-600 dark:text-zinc-400'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>پروژه مستقل از صفر</span>
          </button>
          <button
            type="button"
            onClick={() => setMode('github')}
            className={`inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              mode === 'github'
                ? 'bg-white dark:bg-[#18181b] text-emerald-700 dark:text-[#00d294] shadow-sm'
                : 'text-zinc-600 dark:text-zinc-400'
            }`}
          >
            <Github className="w-3.5 h-3.5" />
            <span>اتصال به گیت‌هاب</span>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div className="space-y-1">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              نام پروژه
            </label>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={mode === 'blank' ? 'مثلاً: وب‌سایت آموزشی جدید من' : 'مثلاً: فروشگاه اینستاگرام'}
              className="w-full rounded-xl border border-slate-200 dark:border-white/[0.1] bg-slate-50 dark:bg-[#09090b] px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#00d294]"
            />
          </div>

          {mode === 'blank' && (
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                فایل‌های اولیه فضای کاری محلی
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setScratchTemplate('static-html')}
                  className={`rounded-lg border px-3 py-2 text-right text-[11px] cursor-pointer transition-colors ${
                    scratchTemplate === 'static-html'
                      ? 'border-emerald-500 dark:border-[#00d294] bg-emerald-50 dark:bg-[#00d294]/10 text-emerald-800 dark:text-[#00d294] font-semibold'
                      : 'border-slate-200 dark:border-white/[0.1] text-slate-600 dark:text-zinc-400'
                  }`}
                >
                  قالب آماده وب (HTML/CSS/JS)
                </button>
                <button
                  type="button"
                  onClick={() => setScratchTemplate('blank')}
                  className={`rounded-lg border px-3 py-2 text-right text-[11px] cursor-pointer transition-colors ${
                    scratchTemplate === 'blank'
                      ? 'border-emerald-500 dark:border-[#00d294] bg-emerald-50 dark:bg-[#00d294]/10 text-emerald-800 dark:text-[#00d294] font-semibold'
                      : 'border-slate-200 dark:border-white/[0.1] text-slate-600 dark:text-zinc-400'
                  }`}
                >
                  فایل کاملاً خالی از صفر
                </button>
              </div>
            </div>
          )}

          {mode === 'github' && (
            <div className="space-y-1">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                لینک ریپازیتوری گیت‌هاب
              </label>
              <input
                dir="ltr"
                type="text"
                inputMode="url"
                autoCapitalize="none"
                autoCorrect="off"
                autoComplete="off"
                spellCheck={false}
                value={repoUrl}
                onChange={(e) => setRepoUrl(e.target.value)}
                onPaste={(e) => {
                  const pasted = e.clipboardData.getData('text');
                  const normalized = normalizeGitHubRepoUrl(pasted);
                  if (normalized && normalized !== pasted) {
                    e.preventDefault();
                    setRepoUrl(normalized);
                  }
                }}
                placeholder="https://github.com/owner/repo یا owner/repo"
                className="w-full rounded-xl border border-slate-200 dark:border-white/[0.1] bg-slate-50 dark:bg-[#09090b] px-3.5 py-2.5 text-xs font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#00d294]"
              />
            </div>
          )}

          <div className="space-y-1">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              هدف اصلی وب‌سایت (اختیاری — بعداً با AI هم تکمیل می‌شود)
            </label>
            <textarea
              rows={3}
              value={mainGoal}
              onChange={(e) => setMainGoal(e.target.value)}
              placeholder="از این سایت چی می‌خواهی؟ برای چه کاربرانی است؟ چه امکاناتی مهم‌تر هستند؟"
              className="w-full rounded-xl border border-slate-200 dark:border-white/[0.1] bg-slate-50 dark:bg-[#09090b] px-3.5 py-2 text-xs sm:text-sm leading-6 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#00d294]"
            />
          </div>

          <div className="space-y-1">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              یادداشت یا ایده اولیه (اختیاری)
            </label>
            <input
              value={ideas}
              onChange={(e) => setIdeas(e.target.value)}
              placeholder="هر نکته یا ایده اولیه که توی ذهنت هست..."
              className="w-full rounded-xl border border-slate-200 dark:border-white/[0.1] bg-slate-50 dark:bg-[#09090b] px-3.5 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#00d294]"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/[0.06] cursor-pointer"
            >
              انصراف
            </button>
            <button
              type="submit"
              className="px-5 py-2.5 rounded-xl bg-emerald-600 dark:bg-[#00d294] hover:opacity-90 text-white dark:text-[#09090b] text-xs font-semibold cursor-pointer"
            >
              {mode === 'blank' ? 'ساخت پروژه و شروع هدف‌گذاری' : 'ایجاد و اتصال به گیت‌هاب'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
