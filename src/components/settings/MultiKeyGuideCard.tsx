'use client';

import { useState } from 'react';
import { Check, KeyRound, ShieldCheck } from 'lucide-react';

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
    <div className="border-t border-b border-zinc-200 dark:border-white/[0.08] py-5 space-y-5">
      {/* Intro */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <h3 className="text-[13.5px] font-semibold text-zinc-950 dark:text-zinc-100">
            آموزش استخر نامحدود کلیدهای API و استفاده همزمان
          </h3>
          <p className="text-[12px] text-zinc-500 dark:text-zinc-400 leading-6 max-w-2xl">
            با اضافه‌کردن چند کلید، اگر یکی به سقف مصرف (429) یا خطا بخورد یا کند شود، به‌صورت خودکار موقتاً رد می‌شود و سایت متوقف نمی‌شود؛ و در حالت ترکیبی می‌توانی همزمان از نظر چند هوش مصنوعی استفاده کنی.
          </p>
        </div>
        {onOpenProviderGuide && (
          <button
            type="button"
            onClick={onOpenProviderGuide}
            className="inline-flex items-center justify-center gap-1.5 min-h-[40px] sm:min-h-[34px] px-3.5 rounded-lg border border-zinc-200 dark:border-white/[0.08] bg-transparent hover:bg-zinc-50 dark:hover:bg-white/[0.05] text-zinc-700 dark:text-zinc-200 text-xs font-medium cursor-pointer transition-colors duration-200 whitespace-nowrap shrink-0 self-start sm:self-center"
          >
            <KeyRound className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
            <span>راهنمای گرفتن کلید هر سرویس</span>
          </button>
        )}
      </div>

      {/* Mode Comparison (hairline column split, zero nested boxes) */}
      <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x md:divide-x-reverse divide-zinc-200 dark:divide-white/[0.08] border-t border-b border-zinc-200 dark:border-white/[0.08]">
        <div className="py-3.5 md:pl-5 space-y-1">
          <div className="text-[12.5px] font-semibold text-zinc-900 dark:text-zinc-100">
            حالت ۱: پشتیبان خودکار (Failover)
          </div>
          <p className="text-[12px] text-zinc-500 dark:text-zinc-400 leading-6">
            در هر درخواست فقط از ۱ کلید استفاده می‌کند تا توکن کمتر مصرف شود. اگر کلید اول خطا داد، کند شد یا محدودیت خورد، خودکار سراغ کلید دوم، سوم و... می‌رود.
          </p>
        </div>

        <div className="py-3.5 md:pr-5 space-y-1">
          <div className="text-[12.5px] font-semibold text-zinc-900 dark:text-zinc-100">
            حالت ۲: مشاوره ترکیبی همزمان (Synthesize)
          </div>
          <p className="text-[12px] text-zinc-500 dark:text-zinc-400 leading-6">
            برای کارهای کلیدی (نقشه راه، هدف اصلی، ایده‌پردازی)، همزمان از ۲ تا ۳ کلید فعال مشورت می‌گیرد و بهترین نکات همه‌شان را در یک پاسخ کامل ترکیب می‌کند.
          </p>
        </div>
      </div>

      {/* Checklist Steps (flat hairline rows) */}
      <div className="divide-y divide-zinc-200 dark:divide-white/[0.08] border-b border-zinc-200 dark:border-white/[0.08]">
        {MULTI_KEY_STEPS.map((step, idx) => {
          const isDone = Boolean(checked[idx]);
          return (
            <button
              key={step.title}
              type="button"
              onClick={() => toggle(idx)}
              className="w-full text-right py-3.5 transition-colors duration-200 flex items-start gap-3 cursor-pointer hover:bg-zinc-50/70 dark:hover:bg-white/[0.02] px-1"
            >
              <span
                className={`w-6 h-6 rounded-md flex items-center justify-center text-[11px] font-mono tabular-nums font-medium shrink-0 mt-0.5 border transition-colors duration-200 ${
                  isDone
                    ? 'bg-emerald-700 dark:bg-emerald-600 border-emerald-700 dark:border-emerald-600 text-white'
                    : 'border-zinc-200 dark:border-white/[0.1] text-zinc-500 dark:text-zinc-400'
                }`}
              >
                {isDone ? <Check className="w-3.5 h-3.5" /> : idx + 1}
              </span>
              <span className="min-w-0 flex-1 space-y-1">
                <span
                  className={`block text-[12.5px] font-medium ${
                    isDone
                      ? 'text-zinc-400 dark:text-zinc-500 line-through'
                      : 'text-zinc-900 dark:text-zinc-100'
                  }`}
                >
                  {step.title}
                </span>
                <span className="block text-[12px] text-zinc-500 dark:text-zinc-400 leading-6">
                  {step.detail}
                </span>
                {!compact && (
                  <span className="block text-[11.5px] text-zinc-600 dark:text-zinc-300 pt-0.5">
                    نکته: {step.tip}
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </div>

      {/* Quick Base URL Reference (flat hairline table) */}
      <div className="space-y-2">
        <div className="text-[12px] font-medium text-zinc-700 dark:text-zinc-300">
          آدرس Base URL پرکاربرد برای افزودن سرویس‌های مختلف به استخر
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 divide-y divide-zinc-200 dark:divide-white/[0.08] border-t border-b border-zinc-200 dark:border-white/[0.08]">
          {QUICK_URLS.map((item) => (
            <div
              key={item.label}
              className="py-2.5 sm:px-2 flex items-center justify-between gap-3 text-[11.5px]"
            >
              <a
                href={item.url}
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-emerald-700 dark:text-emerald-400 hover:underline whitespace-nowrap shrink-0"
              >
                {item.label}
              </a>
              <span
                dir={item.base.startsWith('http') ? 'ltr' : 'rtl'}
                className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400 truncate"
              >
                {item.base}
              </span>
            </div>
          ))}
        </div>
      </div>

      <p className="text-[11.5px] text-zinc-400 dark:text-zinc-500 flex items-center gap-1.5 leading-5">
        <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
        <span>
          ترتیب استفاده: کلیدهای فعال استخر + کلید تکی بالا + (در صورت وجود) Gemini پیش‌فرض سرور. همه کلیدها فقط در مرورگر خودت ذخیره می‌شوند.
        </span>
      </p>
    </div>
  );
}
