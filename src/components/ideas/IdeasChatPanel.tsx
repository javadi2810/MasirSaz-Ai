'use client';

import { useEffect, useRef, useState } from 'react';
import { Loader2, MessageSquare, Send, Sparkles, Trash2 } from 'lucide-react';
import type { ChatMessage, ProjectData } from '@/types';
import { SafeMessageText } from '@/components/SafeMessageText';

const SITE_SECTIONS = [
  'کل وب‌سایت',
  'صفحه اصلی',
  'هدر و منو',
  'نقشه راه و UX',
  'سئو و جذب کاربر',
  'فرم‌ها و تبدیل',
  'داشبورد / پنل',
  'سرعت و عملکرد',
  'بک‌اند و دیتابیس',
  'امنیت',
  'درآمدزایی',
];

interface IdeasChatPanelProps {
  project: ProjectData;
  focusSection: string;
  onChangeFocusSection: (section: string) => void;
  loading: boolean;
  error: string;
  lastModels: string[];
  onSendMessage: (text: string) => void;
  onClearHistory: () => void;
}

export function IdeasChatPanel({
  project,
  focusSection,
  onChangeFocusSection,
  loading,
  error,
  lastModels,
  onSendMessage,
  onClearHistory,
}: IdeasChatPanelProps) {
  const [input, setInput] = useState('');
  const endRef = useRef<HTMLDivElement>(null);
  const history: ChatMessage[] = project.ideasChatHistory || [];

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [history.length, loading]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const text = input.trim();
    if (!text || loading) return;
    setInput('');
    onSendMessage(text);
  };

  const quickPrompts = [
    focusSection && focusSection !== 'کل وب‌سایت'
      ? `برای بهتر شدن «${focusSection}» چند ایده خلاقانه بده`
      : 'بر اساس هدف و کد فعلی، بهترین ایده‌ها برای رشد سایت چیه؟',
    'کدوم تغییر کم‌هزینه‌ترین و بیشترین اثر رو روی کاربر داره؟',
    'چطور این سایت رو برای سئو و موبایل قوی‌تر کنیم؟',
  ];

  return (
    <section className="rounded-[20px] border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#18181b] flex flex-col overflow-hidden min-h-[360px] max-h-[520px]">
      <div className="p-3.5 border-b border-zinc-200 dark:border-white/[0.08] space-y-2.5 shrink-0">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 space-y-0.5">
            <div className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-bold text-zinc-900 dark:text-[#f4f4f5]">
              <MessageSquare className="w-4 h-4 text-emerald-600 dark:text-[#00d294] shrink-0" />
              <span>دستیار ایده‌پردازی متصل به پروژه</span>
            </div>
            <p className="text-[11px] text-zinc-500 dark:text-[#a1a1aa] truncate">
              کم‌مصرف در توکن · متصل به کل ریپو، هدف و ایده‌ها
            </p>
          </div>
          {history.length > 0 && (
            <button
              type="button"
              onClick={onClearHistory}
              aria-label="پاک کردن گفتگوی ایده‌پردازی"
              className="p-1.5 rounded-lg text-zinc-400 hover:text-red-500 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Section focus selector */}
        <div className="flex sm:flex-wrap items-center gap-1.5 overflow-x-auto sm:overflow-visible pb-0.5 pl-2 sm:pl-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {SITE_SECTIONS.map((sec) => {
            const active = (focusSection || 'کل وب‌سایت') === sec;
            return (
              <button
                key={sec}
                type="button"
                onClick={() => onChangeFocusSection(sec)}
                className={`px-2.5 py-1 rounded-full border text-[10.5px] whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  active
                    ? 'bg-emerald-600 dark:bg-[#00d294] border-transparent text-white dark:text-[#09090b] font-semibold'
                    : 'bg-zinc-50 dark:bg-[#09090b] border-zinc-200 dark:border-white/[0.08] text-zinc-600 dark:text-zinc-300 hover:border-[#00d294]/40'
                }`}
              >
                {sec}
              </button>
            );
          })}
        </div>
      </div>

      {/* Chat messages */}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-3 bg-zinc-50/50 dark:bg-[#09090b]/45">
        {history.length === 0 ? (
          <div className="space-y-2.5 py-2">
            <p className="text-xs text-zinc-600 dark:text-[#a1a1aa] leading-6">
              بخش موردنظرت را بالا انتخاب کن و درباره هر تغییری که می‌خواهی با هوش مصنوعی گپ بزن؛ ایده‌های خوب خودکار در «صندوق ایده‌های پیشنهادی» ذخیره می‌شوند.
            </p>
            <div className="grid grid-cols-1 gap-1.5">
              {quickPrompts.map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => onSendMessage(q)}
                  className="text-right px-3 py-2 rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#18181b] hover:border-[#00d294]/50 text-[11.5px] text-zinc-700 dark:text-zinc-200 cursor-pointer transition-colors flex items-center gap-2"
                >
                  <Sparkles className="w-3.5 h-3.5 text-emerald-600 dark:text-[#00d294] shrink-0" />
                  <span>{q}</span>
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
                className={`max-w-[92%] rounded-2xl px-3.5 py-2.5 text-xs leading-6 ${
                  m.role === 'user'
                    ? 'bg-emerald-600 dark:bg-[#00d294] text-white dark:text-[#09090b] font-medium'
                    : 'bg-white dark:bg-[#18181b] border border-zinc-200 dark:border-white/[0.08] text-zinc-800 dark:text-zinc-100'
                }`}
              >
                {m.role === 'user' ? (
                  <span className="whitespace-pre-wrap">{m.content}</span>
                ) : (
                  <SafeMessageText text={m.content} />
                )}
              </div>
              {m.role === 'assistant' && m.referencedFiles && m.referencedFiles.length > 0 && (
                <div
                  dir="ltr"
                  className="mt-1 px-1 text-[10px] font-mono text-zinc-400 truncate max-w-full"
                >
                  Context: {m.referencedFiles.slice(0, 4).join(', ')}
                </div>
              )}
            </div>
          ))
        )}

        {loading && (
          <div className="flex items-center gap-2 text-[11.5px] text-zinc-500">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-[#00d294]" />
            <span>در حال ایده‌پردازی با بررسی فشرده کل پروژه...</span>
          </div>
        )}

        {error && (
          <div className="rounded-lg border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/30 px-3 py-2 text-[11.5px] text-red-700 dark:text-red-300">
            {error}
          </div>
        )}
        <div ref={endRef} />
      </div>

      {lastModels.length > 0 && (
        <div
          dir="ltr"
          className="px-3.5 py-1 text-[10px] font-mono text-zinc-400 border-t border-zinc-200/70 dark:border-white/[0.06] truncate bg-white dark:bg-[#18181b]"
        >
          Models: {lastModels.join(' + ')}
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="p-2.5 border-t border-zinc-200 dark:border-white/[0.08] flex items-center gap-2 bg-white dark:bg-[#18181b] shrink-0"
      >
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={
            focusSection && focusSection !== 'کل وب‌سایت'
              ? `ایده یا سوال درباره «${focusSection}»...`
              : 'درباره هر بخش یا تغییر سایت مشورت کن...'
          }
          className="flex-1 min-w-0 rounded-xl border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#09090b] px-3.5 py-2 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-[#00d294]"
        />
        <button
          type="submit"
          disabled={loading || !input.trim()}
          aria-label="ارسال پیام ایده‌پردازی"
          className="h-9 w-9 rounded-xl bg-emerald-600 dark:bg-[#00d294] hover:opacity-90 disabled:opacity-45 text-white dark:text-[#09090b] inline-flex items-center justify-center shrink-0 cursor-pointer"
        >
          <Send className="w-4 h-4" />
        </button>
      </form>
    </section>
  );
}
