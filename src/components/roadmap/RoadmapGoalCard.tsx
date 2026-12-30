'use client';

import { useState } from 'react';
import {
  Check,
  Loader2,
  Sparkles,
  Target,
  Trash2,
} from 'lucide-react';
import type { AISettings, ChatMessage, ProjectData } from '@/types';
import { goalAdvisorApi } from '@/lib/api';
import { makeId } from '@/lib/storage';
import { SafeMessageText } from '@/components/SafeMessageText';
import { UnifiedAIComposer } from '@/components/UnifiedAIComposer';

interface RoadmapGoalCardProps {
  project: ProjectData;
  settings: AISettings;
  onUpdateMainGoal: (goal: string) => void;
  onUpdateGoalChat: (messages: ChatMessage[]) => void;
  generatingRoadmap: boolean;
  hasRoadmapStages: boolean;
  onGenerateRoadmap: (mode: 'create' | 'update') => void;
}

export function RoadmapGoalCard({
  project,
  settings,
  onUpdateMainGoal,
  onUpdateGoalChat,
  generatingRoadmap,
  hasRoadmapStages,
  onGenerateRoadmap,
}: RoadmapGoalCardProps) {
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [suggestedGoal, setSuggestedGoal] = useState<string | null>(null);
  const [highlights, setHighlights] = useState<string[]>([]);
  const [lastModels, setLastModels] = useState<string[]>([]);

  const history = project.goalChatHistory || [];
  const mainGoal = project.mainGoal || '';

  const askAdvisor = async (promptText?: string) => {
    const text = (promptText ?? input).trim();
    if (!text || loading) return;
    setError('');
    setInput('');
    const userMsg: ChatMessage = {
      id: makeId('gmsg'),
      role: 'user',
      content: text,
      createdAt: new Date().toISOString(),
    };
    const nextHistory = [...history, userMsg];
    onUpdateGoalChat(nextHistory);
    setLoading(true);
    try {
      const res = await goalAdvisorApi({
        settings,
        projectName: project.name,
        mainGoal,
        repoId: project.repoId,
        ideaItems: project.ideaItems || [],
        roadmap: project.roadmap,
        history: nextHistory.map((m) => ({ role: m.role, content: m.content })),
      });
      const assistantMsg: ChatMessage = {
        id: makeId('gmsg'),
        role: 'assistant',
        content: res.reply,
        createdAt: new Date().toISOString(),
        referencedFiles: res.referencedFiles,
        modelsUsed: res.modelsUsed,
      };
      onUpdateGoalChat([...nextHistory, assistantMsg]);
      if (res.suggestedMainGoal) setSuggestedGoal(res.suggestedMainGoal);
      setHighlights(res.keyHighlights || []);
      setLastModels(res.modelsUsed || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در دریافت مشورت از هوش مصنوعی.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#101012] overflow-hidden">
      <div className="grid grid-cols-1 lg:grid-cols-[1.1fr_0.95fr]">
        {/* Main Goal Editor */}
        <div className="p-5 sm:p-6 space-y-3.5 flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Target className="w-4 h-4 text-zinc-500 dark:text-zinc-400 shrink-0" />
              <h2 className="text-[14.5px] sm:text-[15px] font-semibold text-zinc-950 dark:text-zinc-100">
                هدف اصلی وب‌سایت (پایه ساخت نقشه راه)
              </h2>
            </div>
            <span className="text-[11.5px] text-zinc-400 dark:text-zinc-500">
              {project.repoMeta ? `متصل به ${project.repoMeta.owner}/${project.repoMeta.repo}` : 'پروژه مستقل از صفر'}
            </span>
          </div>

          <p className="text-[12.5px] text-zinc-500 dark:text-zinc-400 leading-6">
            دقیق بنویس از این سایت چی می‌خواهی، برای چه کاربرانی است و چه امکاناتی حیاتی هستند. هر زمان ادیتش کردی، نقشه راه دقیقاً بر اساس همین هدف ساخته یا آپدیت می‌شود.
          </p>

          <textarea
            value={mainGoal}
            onChange={(e) => onUpdateMainGoal(e.target.value)}
            rows={7}
            placeholder="مثلاً: یک وب‌سایت آموزشی مدرن برای برنامه‌نویسان فارسی‌زبان که شامل دوره‌های ویدیویی، آزمون تعاملی، پروفایل کاربری، سبد خرید و پنل ادمین باشد. هدف اصلی: جذب سریع کاربر از گوگل و تبدیل آسان به خریدار اشتراک..."
            className="w-full flex-1 min-h-[160px] rounded-lg border border-zinc-200 dark:border-white/[0.08] bg-zinc-50 dark:bg-[#09090b] p-3.5 text-[14px] sm:text-[13px] leading-7 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-600 transition-colors duration-200 focus:outline-none focus:border-emerald-600/60 dark:focus:border-emerald-500/50"
          />

          {highlights.length > 0 && (
            <div className="rounded-lg border border-zinc-200 dark:border-white/[0.07] bg-zinc-50/70 dark:bg-white/[0.025] px-3.5 py-2.5 space-y-1">
              <div className="text-[11.5px] font-medium text-emerald-700 dark:text-emerald-400">
                اولویت‌های پیشنهادی مشاور AI:
              </div>
              <ul className="space-y-0.5 text-[12px] text-zinc-700 dark:text-zinc-300 leading-6">
                {highlights.map((h, i) => (
                  <li key={i}>• {h}</li>
                ))}
              </ul>
            </div>
          )}

          {(() => {
            const canGenerate = Boolean(
              mainGoal.trim() ||
                project.goals?.length ||
                project.ideaItems?.length ||
                project.ideas?.trim() ||
                project.goalChatHistory?.length ||
                project.ideasChatHistory?.length ||
                project.repoId
            );
            return (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={generatingRoadmap || !canGenerate}
                  onClick={() => onGenerateRoadmap(hasRoadmapStages ? 'update' : 'create')}
                  className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[38px] px-4 rounded-lg bg-emerald-700 dark:bg-emerald-600 hover:bg-emerald-800 dark:hover:bg-emerald-500 disabled:opacity-40 text-xs font-semibold text-white transition-[opacity,background-color] duration-200 cursor-pointer whitespace-nowrap"
                >
                  {generatingRoadmap ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {hasRoadmapStages ? 'به‌روزرسانی نقشه از هدف (با حفظ تیک‌ها)' : 'ساخت نقشه راه از این هدف'}
                  </span>
                </button>
                {hasRoadmapStages && (
                  <button
                    type="button"
                    disabled={generatingRoadmap || !canGenerate}
                    onClick={() => onGenerateRoadmap('create')}
                    className="inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[38px] px-3.5 rounded-lg border border-zinc-200 dark:border-white/[0.09] hover:bg-zinc-100 dark:hover:bg-white/[0.05] disabled:opacity-40 text-xs font-medium text-zinc-700 dark:text-zinc-200 transition-colors duration-200 cursor-pointer whitespace-nowrap"
                  >
                    <span>بازسازی کامل از صفر</span>
                  </button>
                )}
              </div>
            );
          })()}
        </div>

        {/* AI Goal Advisor Panel (single elevation split via hairline divider) */}
        <div className="border-t lg:border-t-0 lg:border-r border-zinc-200/80 dark:border-white/[0.07] bg-zinc-50/60 dark:bg-[#0c0c0f] flex flex-col min-h-[320px] max-h-[460px]">
          <div className="px-4 py-3 border-b border-zinc-200/80 dark:border-white/[0.07] flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="inline-flex items-center gap-1.5 text-[13px] font-medium text-zinc-900 dark:text-zinc-100">
                <Sparkles className="w-3.5 h-3.5 text-zinc-400 dark:text-zinc-500 shrink-0" />
                <span>مشاور هوشمند هدف</span>
              </div>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-500 truncate mt-0.5">
                متصل به کل پروژه · کم‌مصرف در توکن
              </p>
            </div>
            {history.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  onUpdateGoalChat([]);
                  setSuggestedGoal(null);
                  setHighlights([]);
                }}
                aria-label="پاک کردن گفتگوی هدف"
                className="p-2 rounded-md text-zinc-400 hover:text-red-500 transition-colors duration-200 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {history.length === 0 ? (
              <div className="space-y-2.5 py-1">
                <p className="text-[12px] text-zinc-500 dark:text-zinc-400 leading-6">
                  از مشاور AI کمک بگیر تا هدفت را حرفه‌ای، دقیق و کامل بنویسی:
                </p>
                <div className="grid grid-cols-1 gap-2">
                  {[
                    'این هدف را بررسی کن و نسخه کامل‌تر و حرفه‌ای‌ترش را بنویس',
                    'بر اساس ریپازیتوری فعلی، چه هدفی برای نسخه بعدی مناسب است؟',
                    'برای ساخت این سایت از صفر، هدف اصلی را ساختاریافته بنویس',
                  ].map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => void askAdvisor(q)}
                      className="text-right min-h-[44px] sm:min-h-[38px] px-3.5 py-2.5 rounded-lg border border-zinc-200/80 dark:border-white/[0.07] bg-white dark:bg-[#141417] hover:bg-zinc-50 dark:hover:bg-white/[0.04] hover:border-zinc-300 dark:hover:border-white/[0.14] text-[12px] leading-5 text-zinc-700 dark:text-zinc-300 cursor-pointer transition-colors duration-200"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              history.map((m) => (
                <div
                  key={m.id}
                  className={`flex flex-col ${m.role === 'user' ? 'items-start' : 'items-end'}`}
                >
                  <div
                    className={`max-w-[92%] rounded-lg px-3.5 py-2 text-[12px] leading-6 ${
                      m.role === 'user'
                        ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-[#09090b] font-medium'
                        : 'bg-white dark:bg-[#141417] border border-zinc-200/80 dark:border-white/[0.07] text-zinc-800 dark:text-zinc-200'
                    }`}
                  >
                    {m.role === 'user' ? (
                      <span className="whitespace-pre-wrap">{m.content}</span>
                    ) : (
                      <SafeMessageText text={m.content} />
                    )}
                  </div>
                </div>
              ))
            )}

            {suggestedGoal && (
              <div className="rounded-lg border border-emerald-500/25 bg-emerald-50/60 dark:bg-emerald-500/[0.06] p-3 space-y-2">
                <div className="text-[11.5px] font-medium text-emerald-800 dark:text-emerald-400">
                  نسخه پیشنهادی برای هدف اصلی:
                </div>
                <p className="text-[11.5px] text-zinc-800 dark:text-zinc-200 leading-6 whitespace-pre-wrap max-h-28 overflow-y-auto">
                  {suggestedGoal}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    onUpdateMainGoal(suggestedGoal);
                    setSuggestedGoal(null);
                  }}
                  className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[32px] px-3 rounded-md bg-emerald-700 dark:bg-emerald-600 hover:bg-emerald-800 dark:hover:bg-emerald-500 text-white text-[11.5px] font-semibold cursor-pointer transition-colors duration-200"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>جایگزینی در هدف اصلی</span>
                </button>
              </div>
            )}

            {loading && (
              <div className="flex items-center gap-1.5 text-[11.5px] text-zinc-500">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-500" />
                <span>در حال تحلیل هدف و ساختار پروژه...</span>
              </div>
            )}

            {error && (
              <div className="rounded-lg border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/30 px-3 py-2 text-[11.5px] text-red-700 dark:text-red-300">
                {error}
              </div>
            )}
          </div>

          {lastModels.length > 0 && (
            <div dir="ltr" className="px-4 py-1.5 text-[10.5px] font-mono text-zinc-400 dark:text-zinc-500 border-t border-zinc-200/70 dark:border-white/[0.06] truncate">
              Models: {lastModels.join(' + ')}
            </div>
          )}

          <div className="p-3 border-t border-zinc-200/80 dark:border-white/[0.07] bg-white dark:bg-[#101012]">
            <UnifiedAIComposer
              value={input}
              onChange={setInput}
              onSubmit={() => void askAdvisor()}
              loading={loading}
              submitLabel="ارسال به مشاور هدف"
              placeholder="از مشاور AI بپرس یا ایده هدفت را بگو..."
            />
          </div>
        </div>
      </div>
    </section>
  );
}
