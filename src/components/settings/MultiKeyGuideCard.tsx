'use client';

import { useState } from 'react';
import {
  Check,
  CheckCircle2,
  KeyRound,
  Layers,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';

interface MultiKeyGuideCardProps {
  onOpenProviderGuide?: () => void;
  compact?: boolean;
}

const MULTI_KEY_STEPS = [
  {
    title: 'هر تعداد کلید از یک یا چند سرویس مختلف بگیر',
    detail:
      'استخر نامحدود است؛ می‌توانی هر تعداد کلید از Gemini، Groq، OpenRouter، Vercel AI Gateway، Cerebras، SambaNova، DeepSeek، OpenAI، Claude یا سرویس دلخواه HTTPS اضافه کنی.',
    tip: 'بهترین ترکیب بدون دردسر: ۲ کلید Gemini (از اکانت/پروژه جدا) + ۱ کلید Groq (مدل openai/gpt-oss-120b).',
  },
  {
    title: 'کلیدها را در فرم «افزودن به استخر» اضافه و اولویت‌بندی کن',
    detail:
      'نام دلخواه بگذار، کلید را Paste کن و «افزودن به استخر» را بزن. سرویس و Base URL برای سرویس‌های شناخته‌شده خودکار تنظیم می‌شوند و می‌توانی مشخص کنی هر کلید برای کارهای «ساده» و «کدنویسی/حساس» فعال باشد.',
    tip: 'با فلش‌های بالا و پایین (↑/↓) ترتیب اولویت ۱، ۲، ۳... را بچین و با دکمه «تست همه» سلامت کلیدها را یک‌جا بررسی کن.',
  },
  {
    title: 'حالت اجرا را بین «پشتیبان خودکار» و «مشاوره ترکیبی» انتخاب کن',
    detail:
      'در Failover از کلیدها به‌ترتیب اولویت استفاده می‌شود و کلیدهای کند یا خطادار موقتاً به‌صورت خودکار رد می‌شوند؛ در Synthesize همزمان از چند کلید برای پاسخ ترکیبی مشورت گرفته می‌شود.',
    tip: 'برای مصرف کمتر توکن روی Failover بگذار؛ برای تحلیل عمیق و نقشه راه روی «مشاوره ترکیبی همزمان» بگذار.',
  },
  {
    title: 'مدیریت زنده بدون پاک شدن کلیدها',
    detail:
      'هر کلید دکمه فعال/خاموش، نمایش/مخفی، تست تکی و حذف دارد؛ با خاموش‌کردن موقت یک کلید بدون حذف شدنش از چرخه خارج می‌شود.',
    tip: 'پس از دریافت پاسخ، نام مدل‌های شرکت‌کننده در تولید جواب نمایش داده می‌شود.',
  },
];

const QUICK_URLS = [
  { label: 'Gemini (رایگان)', url: 'https://aistudio.google.com/apikey', base: 'بدون Base URL' },
  { label: 'Groq (سریع و رایگان)', url: 'https://console.groq.com/keys', base: 'https://api.groq.com/openai/v1' },
  { label: 'OpenRouter (چندمدلی)', url: 'https://openrouter.ai/keys', base: 'https://openrouter.ai/api/v1' },
  { label: 'Vercel AI Gateway', url: 'https://vercel.com/javadi2810/~/ai-gateway/api-keys', base: 'https://ai-gateway.vercel.sh/v1' },
  { label: 'Cerebras (فوق‌سریع)', url: 'https://cloud.cerebras.ai/', base: 'https://api.cerebras.ai/v1' },
  { label: 'SambaNova Cloud', url: 'https://cloud.sambanova.ai/apis', base: 'https://api.sambanova.ai/v1' },
  { label: 'FreeModel (OpenAI-Compatible)', url: 'https://freemodel.in/dashboard/api-keys', base: 'https://freemodel.in/v1' },
  { label: 'DeepSeek (اقتصادی)', url: 'https://platform.deepseek.com/api_keys', base: 'https://api.deepseek.com/v1' },
];

export function MultiKeyGuideCard({
  onOpenProviderGuide,
  compact = false,
}: MultiKeyGuideCardProps) {
  const [checked, setChecked] = useState<Record<number, boolean>>({});

  const toggle = (idx: number) =>
    setChecked((prev) => ({ ...prev, [idx]: !prev[idx] }));

  return (
    <div className="rounded-xl border border-emerald-500/25 dark:border-[#00d294]/25 bg-emerald-50/40 dark:bg-[#09090b]/65 p-3.5 sm:p-4 space-y-4">
      {/* Intro */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="space-y-1 min-w-0">
          <div className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-bold text-zinc-900 dark:text-[#f4f4f5]">
            <Layers className="w-4 h-4 text-emerald-600 dark:text-[#00d294] shrink-0" />
            <span>آموزش استخر نامحدود کلیدهای API و استفاده همزمان</span>
          </div>
          <p className="text-[11.5px] sm:text-xs text-zinc-600 dark:text-zinc-400 leading-6">
            با اضافه‌کردن چند کلید، اگر یکی به سقف مصرف (429) یا خطا بخورد یا کند شود، به‌صورت خودکار موقتاً رد می‌شود و سایت متوقف نمی‌شود؛ و در حالت ترکیبی می‌توانی همزمان از نظر چند هوش مصنوعی استفاده کنی.
          </p>
        </div>
        {onOpenProviderGuide && (
          <button
            type="button"
            onClick={onOpenProviderGuide}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-500/35 dark:border-[#00d294]/35 bg-white dark:bg-[#18181b] hover:bg-emerald-50 dark:hover:bg-[#00d294]/10 text-emerald-700 dark:text-[#00d294] text-[11px] font-semibold cursor-pointer whitespace-nowrap shrink-0 self-start sm:self-center"
          >
            <KeyRound className="w-3.5 h-3.5 shrink-0" />
            <span>راهنمای گرفتن کلید هر سرویس</span>
          </button>
        )}
      </div>

      {/* Mode Comparison */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
        <div className="rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#18181b] p-3 space-y-1.5">
          <div className="inline-flex items-center gap-1.5 text-xs font-bold text-zinc-900 dark:text-[#f4f4f5]">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-[#00d294] shrink-0" />
            <span>حالت ۱: پشتیبان خودکار (Failover)</span>
          </div>
          <p className="text-[11px] sm:text-[11.5px] text-zinc-600 dark:text-zinc-400 leading-5">
            در هر درخواست فقط از ۱ کلید استفاده می‌کند تا توکن کمتر مصرف شود. اگر کلید اول خطا داد، کند شد یا محدودیت خورد، خودکار سراغ کلید دوم، سوم و... می‌رود.
          </p>
        </div>

        <div className="rounded-xl border border-emerald-500/30 dark:border-[#00d294]/30 bg-white dark:bg-[#18181b] p-3 space-y-1.5">
          <div className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 dark:text-[#00d294]">
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            <span>حالت ۲: مشاوره ترکیبی همزمان (Synthesize)</span>
          </div>
          <p className="text-[11px] sm:text-[11.5px] text-zinc-600 dark:text-zinc-400 leading-5">
            برای کارهای کلیدی (نقشه راه، هدف اصلی، ایده‌پردازی)، همزمان از ۲ تا ۳ کلید فعال مشورت می‌گیرد و بهترین نکات همه‌شان را در یک پاسخ کامل ترکیب می‌کند.
          </p>
        </div>
      </div>

      {/* Checklist Steps */}
      <div className="space-y-2">
        {MULTI_KEY_STEPS.map((step, idx) => {
          const isDone = Boolean(checked[idx]);
          return (
            <button
              key={step.title}
              type="button"
              onClick={() => toggle(idx)}
              className={`w-full text-right rounded-xl border p-3 transition-colors flex items-start gap-2.5 cursor-pointer ${
                isDone
                  ? 'border-emerald-500/40 bg-emerald-50/70 dark:bg-emerald-950/20'
                  : 'border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#18181b] hover:border-[#00d294]/40'
              }`}
            >
              <span
                className={`w-6 h-6 rounded-lg flex items-center justify-center text-[11px] font-bold shrink-0 mt-0.5 ${
                  isDone
                    ? 'bg-emerald-600 dark:bg-[#00d294] text-white dark:text-[#09090b]'
                    : 'bg-zinc-100 dark:bg-white/[0.08] text-zinc-700 dark:text-zinc-200'
                }`}
              >
                {isDone ? <Check className="w-3.5 h-3.5" /> : idx + 1}
              </span>
              <span className="min-w-0 flex-1 space-y-0.5">
                <span
                  className={`block text-xs font-semibold ${
                    isDone
                      ? 'text-emerald-800 dark:text-emerald-300 line-through'
                      : 'text-zinc-900 dark:text-[#f4f4f5]'
                  }`}
                >
                  {step.title}
                </span>
                <span className="block text-[11px] sm:text-[11.5px] text-zinc-600 dark:text-zinc-400 leading-5">
                  {step.detail}
                </span>
                {!compact && (
                  <span className="block text-[10.5px] text-emerald-700 dark:text-[#00d294] pt-0.5">
                    نکته: {step.tip}
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </div>

      {/* Quick Base URL Reference */}
      <div className="space-y-1.5">
        <div className="text-[11px] font-semibold text-zinc-700 dark:text-zinc-300">
          آدرس Base URL پرکاربرد برای افزودن سرویس‌های مختلف به استخر:
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
          {QUICK_URLS.map((item) => (
            <div
              key={item.label}
              className="rounded-lg border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#18181b] px-2.5 py-2 flex items-center justify-between gap-2 text-[11px]"
            >
              <a
                href={item.url}
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-emerald-700 dark:text-[#00d294] hover:underline whitespace-nowrap shrink-0"
              >
                {item.label}
              </a>
              <span
                dir={item.base.startsWith('http') ? 'ltr' : 'rtl'}
                className="font-mono text-[10px] text-zinc-500 dark:text-zinc-400 truncate"
              >
                {item.base}
              </span>
            </div>
          ))}
        </div>
      </div>

      <p className="text-[11px] text-zinc-500 dark:text-zinc-400 flex items-center gap-1.5 leading-5">
        <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-[#00d294] shrink-0" />
        <span>
          ترتیب استفاده: کلیدهای فعال استخر + کلید تکی بالا + (در صورت وجود) Gemini پیش‌فرض سرور. همه کلیدها فقط در مرورگر خودت ذخیره می‌شوند.
        </span>
      </p>
    </div>
  );
}
