'use client';

import { useEffect, useState } from 'react';
import { Save, X } from 'lucide-react';
import type { GoalItem, IdeaCategory, IdeaItem, PriorityLevel } from '@/types';
import { IDEA_CATEGORY_LABELS } from '@/lib/exportUtils';

interface IdeaEditModalProps {
  idea: IdeaItem | null;
  goals: GoalItem[];
  onClose: () => void;
  onSave: (updated: IdeaItem) => void;
}

export function IdeaEditModal({ idea, goals, onClose, onSave }: IdeaEditModalProps) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<PriorityLevel>('medium');
  const [status, setStatus] = useState<IdeaItem['status']>('idea');
  const [category, setCategory] = useState<IdeaCategory>('feature');
  const [targetSection, setTargetSection] = useState('');
  const [goalId, setGoalId] = useState('');
  const [targetFilesText, setTargetFilesText] = useState('');
  const [commitMessage, setCommitMessage] = useState('');
  const [prompt, setPrompt] = useState('');

  useEffect(() => {
    if (!idea) return;
    setTitle(idea.title || '');
    setDescription(idea.description || '');
    setPriority(idea.priority || 'medium');
    setStatus(idea.status || 'idea');
    setCategory(idea.category || 'feature');
    setTargetSection(idea.targetSection || '');
    setGoalId(idea.goalId || '');
    setTargetFilesText((idea.targetFiles || []).join('\n'));
    setCommitMessage(idea.commitMessage || '');
    setPrompt(idea.prompt || '');
  }, [idea]);

  if (!idea) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedTitle = title.trim();
    if (!cleanedTitle) return;
    onSave({
      ...idea,
      title: cleanedTitle,
      description: description.trim(),
      priority,
      status,
      category,
      targetSection: targetSection.trim() || undefined,
      goalId: goalId || undefined,
      targetFiles: targetFilesText
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean),
      commitMessage: commitMessage.trim() || undefined,
      prompt: prompt.trim() || undefined,
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-[2px]">
      <div className="absolute inset-0" onClick={onClose} aria-hidden="true" />
      <div className="relative z-10 w-full max-w-2xl max-h-[90dvh] flex flex-col rounded-2xl border border-zinc-200 dark:border-white/[0.1] bg-white dark:bg-[#18181b] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-b border-zinc-200 dark:border-white/[0.08] shrink-0">
          <h2 className="text-sm sm:text-base font-bold text-zinc-900 dark:text-[#f4f4f5]">
            ویرایش کامل ایده {idea.number ? `#${idea.number}` : ''}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="بستن"
            className="p-1.5 rounded-lg text-zinc-500 hover:bg-zinc-100 dark:hover:bg-white/[0.06] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 space-y-3.5">
          <div className="space-y-1">
            <label className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
              عنوان ایده
            </label>
            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full rounded-xl border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#09090b] px-3.5 py-2.5 text-sm text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-[#00d294]"
            />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="space-y-1">
              <label className="text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
                دسته‌بندی
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as IdeaCategory)}
                className="w-full rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#09090b] px-2.5 py-2 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-[#00d294]"
              >
                {(Object.keys(IDEA_CATEGORY_LABELS) as IdeaCategory[]).map((cat) => (
                  <option key={cat} value={cat}>
                    {IDEA_CATEGORY_LABELS[cat]}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
                اولویت
              </label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as PriorityLevel)}
                className="w-full rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#09090b] px-2.5 py-2 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-[#00d294]"
              >
                <option value="critical">بحرانی</option>
                <option value="high">بالا</option>
                <option value="medium">متوسط</option>
                <option value="low">بعداً</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
                وضعیت
              </label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as IdeaItem['status'])}
                className="w-full rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#09090b] px-2.5 py-2 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-[#00d294]"
              >
                <option value="idea">ایده باز</option>
                <option value="planned">در نقشه راه</option>
                <option value="done">انجام‌شده</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
                هدف مرتبط
              </label>
              <select
                value={goalId}
                onChange={(e) => setGoalId(e.target.value)}
                className="w-full rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#09090b] px-2.5 py-2 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-[#00d294]"
              >
                <option value="">بدون هدف</option>
                {goals.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.title}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
              بخش هدف در وب‌سایت (مثلاً صفحه اصلی، سبد خرید، سئو...)
            </label>
            <input
              value={targetSection}
              onChange={(e) => setTargetSection(e.target.value)}
              placeholder="نام صفحه یا بخش سایت"
              className="w-full rounded-xl border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#09090b] px-3.5 py-2 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-[#00d294]"
            />
          </div>

          <div className="space-y-1">
            <label className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
              توضیح و هدف ایده
            </label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full rounded-xl border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#09090b] px-3.5 py-2 text-xs leading-6 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-[#00d294]"
            />
          </div>

          <div className="space-y-1">
            <label className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
              پرامپت اجرایی آماده کپی
            </label>
            <textarea
              rows={4}
              dir="auto"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="پرامپت دقیق پیاده‌سازی این ایده..."
              className="w-full rounded-xl border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#09090b] px-3.5 py-2 text-xs leading-6 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-[#00d294]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="space-y-1">
              <label className="text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
                فایل‌های مرتبط (هر مسیر در یک خط)
              </label>
              <textarea
                rows={2}
                dir="ltr"
                value={targetFilesText}
                onChange={(e) => setTargetFilesText(e.target.value)}
                placeholder="src/components/Header.tsx"
                className="w-full rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#09090b] px-3 py-2 text-[11px] font-mono text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-[#00d294]"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
                پیام کامیت پیشنهادی
              </label>
              <input
                dir="ltr"
                value={commitMessage}
                onChange={(e) => setCommitMessage(e.target.value)}
                placeholder="feat: add feature"
                className="w-full rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#09090b] px-3 py-2 text-[11px] font-mono text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-[#00d294]"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-200 dark:border-white/[0.08]">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg text-xs text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-white/[0.06] cursor-pointer"
            >
              انصراف
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-lg bg-emerald-600 dark:bg-[#00d294] hover:opacity-90 text-white dark:text-[#09090b] text-xs font-semibold cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>ذخیره تغییرات</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
