'use client';

import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Bot,
  CheckCircle2,
  Code2,
  FolderGit2,
  Globe,
  HelpCircle,
  Lightbulb,
  ListChecks,
  MessageSquare,
  Palette,
  RefreshCw,
  ScanSearch,
  Settings,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import type { ActiveTab } from '@/types';
import { useAnimatedModal } from '@/hooks/useAnimatedModal';

interface SiteGuideModalProps {
  open: boolean;
  onClose: () => void;
  onNavigateTab: (tab: ActiveTab) => void;
  onOpenCodeEditor?: () => void;
  onOpenBrowserTest?: () => void;
}

type GuideSectionId = 'overview' | 'sections' | 'workflow' | 'ai' | 'security';

const GUIDE_TABS: Array<{
  id: GuideSectionId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'overview', label: 'معرفی و هدف', icon: Sparkles },
  { id: 'sections', label: 'همه بخش‌ها', icon: ListChecks },
  { id: 'workflow', label: 'آموزش گام‌به‌گام', icon: CheckCircle2 },
  { id: 'ai', label: 'هوش مصنوعی', icon: Bot },
  { id: 'security', label: 'امنیت و نکات', icon: ShieldCheck },
];

type AppSectionTarget = ActiveTab | 'code_editor' | 'browser_test';

type AppSectionCard = {
  id: AppSectionTarget;
  title: string;
  icon: React.ComponentType<{ className?: string }>;
  summary: string;
  capabilities: string[];
  actionLabel?: string;
};

const APP_SECTIONS: AppSectionCard[] = [
  {
    id: 'code_editor',
    title: 'AI Code Editor (محیط شبیه VS Code)',
    icon: Code2,
    summary:
      'با کلیک روی دکمه «کد ادیتور» در هدر یا کنار نشان masirSaz، یک ادیتور کد قابل تغییر اندازه با پیش‌نمایش زنده/دوپنجره‌ای، جست‌وجوی سریع (Ctrl+P) و دستیار AI باز می‌شود که به اسکیل‌های متصل پروژه هم دسترسی دارد.',
    capabilities: [
      'مرورگر فایل، تب‌های متعدد کد، شماره‌گذاری خطوط، Ctrl+S و Ctrl+P و بازگشت به HEAD',
      'تیک‌خوردن خودکار فایل بازشده در زمینه چت و اعمال فوری اسکیل‌های متصل پروژه',
      'دکمه «مشاهده تغییرات» (Diff خط‌به‌خط)، پیش‌نمایش زنده و دانلود تکی یا ZIP کل نسخه ویرایش‌شده',
      'تغییر حتی یک کلمه (حتی قبل از ذخیره) نشانگر پروژه را بلافاصله برای جلوگیری از بازنویسی علامت‌گذاری می‌کند',
    ],
    actionLabel: 'باز کردن کد ادیتور',
  },
  {
    id: 'browser_test',
    title: 'تست مرورگر زنده و ریسپانسیو',
    icon: Globe,
    summary:
      'آدرس زنده پروژه را در نماهای موبایل (۳۹۰px)، تبلت (۷۶۸px) و دسکتاپ بررسی کنید، اسکرین‌شات پیوست کنید و ایرادات بصری و تعاملی را با کمک هوش مصنوعی مستقیم به لیست ایرادات بفرستید.',
    capabilities: [
      'پیش‌نمایش هم‌اندازه موبایل، تبلت و دسکتاپ برای کشف سریع اسکرول افقی یا به‌هم‌ریختگی',
      'پیوست یا چسباندن اسکرین‌شات (Ctrl+V) برای بررسی ظاهری و خوانایی واقعی',
      'تبدیل یک‌کلیکی یافته‌های تست به ایراد قابل پیگیری در تب نقد و بررسی',
      'ذخیره گزارش و امتیاز تست در تاریخچه پروژه',
    ],
    actionLabel: 'رفتن به تست مرورگر',
  },
  {
    id: 'repo',
    title: 'ریپازیتوری (کلون و Pull محافظت‌شده)',
    icon: FolderGit2,
    summary:
      'لینک ریپازیتوری گیت‌هاب را متصل می‌کند یا پروژه محلی از صفر می‌سازد. در «پروژه‌های من» هر مخزنی که با گیت‌هاب تفاوت داشته باشد هشدار می‌گیرد و تنها پس از Pull تمیز تایید همگامی می‌گیرد.',
    capabilities: [
      'هشدار ریسک و گزینه دانلود ZIP هم روی دکمه Pull و هم روی دکمه کلون در صورت وجود حتی یک تغییر محلی',
      'دانلود فایل‌های تکی یا آرشیو ZIP از HEAD و ۲ کامیت قبلی + نسخه ویرایش‌شده فعلی',
      'کارت انتقال پروژه محلی (شروع از صفر) به گیت‌هاب و مرورگر سریع درخت فایل‌ها',
      'گیت‌هاب اصلی دست‌نخورده می‌ماند؛ هیچ Push خودکاری انجام نمی‌شود',
    ],
  },
  {
    id: 'ideas',
    title: 'ایده‌ها و اهداف (ارزیابی قبل از اجرا)',
    icon: Lightbulb,
    summary:
      'اهداف اصلی و ایده‌های شماره‌گذاری‌شده پروژه را ثبت و اولویت‌بندی کنید و قبل از اضافه کردن هر ایده جدید، با هوش مصنوعی ارزیابی کنید که آیا به درد پروژه می‌خورد یا نه.',
    capabilities: [
      'پنل اهداف اصلی پروژه و گفتگوی تحلیلی قبل از ثبت هر ایده (ارزش، ریسک، تناسب فنی)',
      'شماره‌گذاری خودکار و وضعیت‌دهی (ایده، در نقشه راه، انجام‌شده)',
      'تولید یا به‌روزرسانی کامل نقشه راه از روی ایده‌ها و کد واقعی',
      'اتصال خودکار ایده‌ها به مراحل موجود در نقشه راه',
    ],
  },
  {
    id: 'roadmap',
    title: 'نقشه راه (چک‌لیست و اجرای یک‌کلیکی)',
    icon: ListChecks,
    summary:
      'پروژه را به فازها و مراحل عملیاتی دقیق می‌شکند و برای هر مرحله، دلیل اهمیت، فایل‌های مرتبط، معیار تکمیل، پرامپت حرفه‌ای آماده کپی، پیام کامیت و دکمه «اجرا در کد ادیتور» می‌سازد.',
    capabilities: [
      'چک‌لیست تیک‌زدنی با کارت هدف و محاسبه درصد پیشرفت واقعی',
      'دکمه «اجرا در کد ادیتور» برای ارسال مستقیم پرامپت مرحله به دستیار ویرایش کد',
      'چت اختصاصی روی هر مرحله برای اصلاح یا ساده‌تر کردن آن',
      'افزودن/ویرایش دستی مراحل، فیلتر بر اساس ایده و خروجی JSON / Markdown',
    ],
  },
  {
    id: 'review',
    title: 'نقد و ایرادات (Clean Code، ممیزی و درآمدزایی)',
    icon: ScanSearch,
    summary:
      'کل کد پروژه را از نگاه یک بازبین ارشد نقد می‌کند، Clean Code را می‌سنجد، ایرادات واقعی را با راه‌حل لیست می‌کند و بخش‌های تست مرورگر، ممیزی نهایی و تحلیل درآمدزایی را در اختیار می‌گذارد.',
    capabilities: [
      'نقد کامل کد (Clean Code، خوانایی، معماری و اولویت بعدی) و لیست ایرادات با پرامپت رفع',
      'تب «تست مرورگر» و بررسی ظاهری برای کنترل ریسپانسیو و تجربه کاربری',
      'ممیزی نهایی «آیا پروژه‌ام تکمیل شده؟» با امتیازدهی ستاره‌ای و موارد جامانده',
      'گفتگوی آزاد نقد (با پیوست عکس/فایل) و دکمه یک‌کلیکه «افزودن به ایرادات»',
    ],
  },
  {
    id: 'design',
    title: 'اسکیل و اتصالات + نقد کامپوننت',
    icon: Palette,
    summary:
      'مخازن طراحی، قوانین ضدکلیشه (فایل‌های SKILL.md / README.md) و دستورالعمل‌های دستی را به AI Code Editor متصل کنید و در زیرتب «نقد کامپوننت» استایل هر فایل یا صفحه را جداگانه نقد و بازطراحی کنید.',
    capabilities: [
      'اتصال اسکیل‌های پیشنهادی گیت‌هاب یا واردکردن لینک مخزن دلخواه برای خواندن SKILL.md',
      'ساخت/ویرایش اسکیل دستی، کلید فعال/غیرفعال و بنر شفافیت اسکیل‌های متصل به ادیتور',
      'زیرتب «نقد کامپوننت» برای امتیازدهی UI/UX و تولید پرامپت یا پیش‌نویس کد جدید',
      'همگام‌سازی یک‌کلیکی اسکیل‌ها از گیت‌هاب بدون هیچ Push خودکار',
    ],
  },
  {
    id: 'chat',
    title: 'گفتگو با AI (هم‌فکر کامل پروژه)',
    icon: MessageSquare,
    summary:
      'یک دستیار معماری و محصول که به آخرین نسخه کد (شامل تغییرات محلی)، اهداف، ایده‌ها، نقشه راه کامل، نقد و ایرادات و گزارش‌های Pull متصل است و درباره کل پروژه پاسخ دقیق و مستند می‌دهد.',
    capabilities: [
      'دسترسی به کل ساختار و فایل‌های اصلی/مرتبط آخرین نسخه ریپازیتوری',
      'آگاهی از توضیحات کامل ایده‌ها، مراحل نقشه راه، ایرادات و ممیزی نهایی',
      'پشتیبانی از ارسال یا چسباندن (Ctrl+V) اسکرین‌شات، PDF و فایل متنی/کد',
      'پیشنهاد گام بعدی، پیام کامیت و ارجاع به فایل‌های واقعی بررسی‌شده',
    ],
  },
  {
    id: 'settings',
    title: 'تنظیمات (استخر نامحدود کلیدها، بکاپ و PWA)',
    icon: Settings,
    summary:
      'مدیریت استخر نامحدود کلیدهای API با اولویت‌بندی، تنظیم کاربرد هر کلید، توکن گیت‌هاب، حالت تاریک/روشن، بکاپ JSON، دانلود ZIP سورس و نصب PWA.',
    capabilities: [
      'پشتیبانی از Gemini، OpenAI، Claude، OpenRouter، DeepSeek، Groq، Vercel AI Gateway، Cerebras، SambaNova و سرویس دلخواه HTTPS',
      'استخر نامحدود با دکمه «تست همه»، حالت Failover و مشاوره ترکیبی (Synthesize)',
      'بخش «راهنمای چند کلید» به‌صورت پیش‌فرض بسته است و با کلیک باز می‌شود',
      'خروجی/بازیابی JSON پروژه‌ها، دانلود ZIP سورس و دکمه نصب اپلیکیشن (PWA)',
    ],
  },
];

const WORKFLOW_STEPS = [
  {
    num: '۱',
    title: 'ورود اختیاری و کلون ریپازیتوری',
    desc: 'می‌توانید به‌صورت مهمان کار کنید یا با دکمه «ورود / عضویت» حساب شخصی بسازید. سپس در تب «ریپازیتوری» لینک گیت‌هاب را کلون کنید.',
  },
  {
    num: '۲',
    title: 'ثبت ایده‌ها و ساخت نقشه راه',
    desc: 'در تب «ایده‌ها» اول هدف و ایده‌های جدید را با AI بسنجید، سپس با یک کلیک نقشه راه فازبندی‌شده همراه با فایل‌های مرتبط، پرامپت دقیق و پیام کامیت تولید کنید.',
  },
  {
    num: '۳',
    title: 'ویرایش کد در AI Code Editor',
    desc: 'روی دکمه «کد ادیتور» در هدر یا کنار نشان masirSaz بزنید. فایل‌ها را دستی یا با کمک دستیار AI ویرایش کنید و با دکمه «مشاهده تغییرات» Diff خط‌به‌خط بگیرید.',
  },
  {
    num: '۴',
    title: 'تست مرورگر و بررسی ریسپانسیو',
    desc: 'در بخش «تست مرورگر» آدرس پیش‌نمایش را روی عرض‌های موبایل، تبلت و دسکتاپ ببینید و ایرادات بصری را ثبت کنید.',
  },
  {
    num: '۵',
    title: 'دانلود نسخه ویرایش‌شده و Push دستی',
    desc: 'از داخل کد ادیتور یا تب «ریپازیتوری»، فایل تکی یا کل ZIP را دانلود کرده، جایگزین پروژه محلی خود کنید و روی گیت‌هاب Push بزنید.',
  },
  {
    num: '۶',
    title: 'Pull ایمن، نقد Clean Code و ممیزی نهایی',
    desc: 'دکمه Pull هنگام وجود تغییر محلی هشدار ریسک می‌دهد؛ بعد از Push و Pull تمیز، نقد کد و ممیزی آمادگی انتشار را اجرا کنید.',
  },
];

const FAQ_ITEMS = [
  {
    q: 'آیا MasirSaz به‌صورت خودکار روی گیت‌هاب من Push می‌کند؟',
    a: 'خیر. هیچ Push خودکاری به گیت‌هاب انجام نمی‌شود. ویرایش‌ها داخل AI Code Editor فقط روی نسخه محلی سرور اعمال می‌شوند تا ابتدا Diff را ببینید، فایل یا ZIP را دانلود کنید و خودتان در گیت‌هاب Push بزنید.',
  },
  {
    q: 'اگر در حال ویرایش کد دکمه کلون یا Pull را بزنم تغییرات پاک می‌شوند؟',
    a: 'خیر. حتی اگر یک کلمه تغییر داده باشید، نشانگر پروژه هشدار می‌دهد، Pull خودکار متوقف می‌ماند و زدن کلون یا Pull پاپ‌آپ هشدار همراه با لیست فایل‌ها و دانلود ZIP باز می‌کند.',
  },
  {
    q: 'چطور کدهای ۲ کامیت قبلی یا نسخه ویرایش‌شده را دانلود کنم؟',
    a: 'در تب «ریپازیتوری» بخش «آخرین کامیت‌ها و دانلود» قرار دارد که HEAD و ۲ کامیت قبلی را با امکان دانلود تکی فایل‌ها و دانلود ZIP کامل هر کامیت نمایش می‌دهد.',
  },
  {
    q: 'حساب کاربری و کلیدهای API کجا ذخیره می‌شوند؟',
    a: 'در حالت مهمان پروژه‌ها در مرورگر ذخیره می‌شوند و اگر حساب کاربری بسازید، پروژه‌ها به‌صورت ایزوله با رمز عبور هش‌شده برای همان حساب نگه‌داری می‌شوند. کلیدهای API و توکن گیت‌هاب فقط در مرورگر خودتان (localStorage) می‌مانند.',
  },
  {
    q: 'چطور از استخر نامحدود کلیدهای هوش مصنوعی استفاده کنم؟',
    a: 'در تب «تنظیمات» می‌توانید هر تعداد کلید از سرویس‌های مختلف اضافه و اولویت‌بندی کنید، کاربرد هر کلید را جدا تعیین کنید و بین پشتیبان خودکار (Failover) و مشاوره ترکیبی جابه‌جا شوید.',
  },
  {
    q: 'اگر ریست سرور اتفاق بیفتد اطلاعاتم از بین می‌رود؟',
    a: 'پروژه‌ها، ایده‌ها، تیک‌ها و چت‌ها در مرورگر (یا حساب کاربری شما) می‌مانند و می‌توانید از تنظیمات بکاپ JSON بگیرید. فایل‌های ریپازیتوری کلون‌شده روی فضای موقت سرور هستند؛ پس قبل از خروج تغییرات را ZIP دانلود کنید.',
  },
];

export function SiteGuideModal({
  open,
  onClose,
  onNavigateTab,
  onOpenCodeEditor,
  onOpenBrowserTest,
}: SiteGuideModalProps) {
  const [section, setSection] = useState<GuideSectionId>('overview');
  const { rendered, backdropClass, dialogClass } = useAnimatedModal(open, 150);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const lastFocusedRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    lastFocusedRef.current = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const focusTimer = window.setTimeout(() => {
      closeButtonRef.current?.focus({ preventScroll: true });
    }, 20);

    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => {
      window.clearTimeout(focusTimer);
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKey);
      lastFocusedRef.current?.focus?.({ preventScroll: true });
    };
  }, [open, onClose]);

  if (!rendered) return null;

  const jumpToSection = (id: AppSectionTarget) => {
    if (id === 'code_editor') {
      if (onOpenCodeEditor) onOpenCodeEditor();
      onClose();
      return;
    }
    if (id === 'browser_test') {
      if (onOpenBrowserTest) {
        onOpenBrowserTest();
      } else {
        onNavigateTab('review');
      }
      onClose();
      return;
    }
    onNavigateTab(id);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-5 overflow-x-hidden"
      role="dialog"
      aria-modal="true"
      aria-labelledby="site-guide-title"
    >
      <div
        className={`fixed inset-0 bg-black/65 backdrop-blur-[2px] ${backdropClass}`}
        onClick={onClose}
        aria-hidden="true"
      />

      <div
        className={`relative z-10 w-full max-w-4xl max-h-[92dvh] sm:max-h-[88vh] flex flex-col rounded-t-2xl sm:rounded-xl border border-zinc-200 dark:border-white/[0.1] bg-white dark:bg-[#101012] shadow-2xl overflow-hidden ${dialogClass}`}
      >
        {/* Header */}
        <div className="px-4 sm:px-6 py-4 border-b border-zinc-200 dark:border-white/[0.08] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-white/[0.04] text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <BookOpen className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2
                id="site-guide-title"
                className="text-base sm:text-lg font-semibold text-zinc-950 dark:text-zinc-50 truncate"
              >
                راهنمای کامل «masirSaz»
              </h2>
              <p className="text-xs text-zinc-600 dark:text-zinc-400 truncate">
                آشنایی سریع با کد ادیتور، تست مرورگر، نقشه راه و مدیریت امن کلیدها
              </p>
            </div>
          </div>

          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="بستن راهنما"
            className="inline-flex items-center justify-center w-11 h-11 sm:w-9 sm:h-9 rounded-lg text-zinc-600 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-zinc-50 hover:bg-zinc-100 dark:hover:bg-white/[0.06] transition-colors duration-200 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div
          className="px-4 sm:px-6 py-2 border-b border-zinc-200 dark:border-white/[0.08] flex items-center gap-1.5 overflow-x-auto shrink-0"
          role="tablist"
          aria-label="بخش‌های راهنما"
        >
          {GUIDE_TABS.map((t) => {
            const Icon = t.icon;
            const active = section === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSection(t.id)}
                className={`inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[34px] px-3.5 rounded-lg text-xs font-medium transition-colors duration-200 whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-zinc-900 dark:bg-white/[0.12] text-white dark:text-zinc-50'
                    : 'text-zinc-600 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-white/[0.05]'
                }`}
              >
                <Icon
                  className={`w-3.5 h-3.5 shrink-0 ${
                    active ? 'text-emerald-300 dark:text-emerald-400' : 'text-zinc-500 dark:text-zinc-400'
                  }`}
                />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto overflow-x-hidden px-4 sm:px-6 py-5 space-y-6 text-sm leading-7 text-zinc-700 dark:text-zinc-300">
          {section === 'overview' && (
            <div className="space-y-6">
              <div className="pb-5 border-b border-zinc-200 dark:border-white/[0.08] space-y-2">
                <h3 className="text-base font-semibold text-zinc-950 dark:text-zinc-50">
                  masirSaz دقیقاً چیکار می‌کند؟
                </h3>
                <p className="text-sm leading-7 text-zinc-700 dark:text-zinc-300 max-w-3xl">
                  <strong className="font-semibold text-zinc-950 dark:text-zinc-50">masirSaz</strong>{' '}
                  یک میز کار فارسی برای برنامه‌ریزی، نقد Clean Code، تست مرورگر و ویرایش عملی پروژه‌ها است. همه چیز از کلون گیت‌هاب تا{' '}
                  <strong className="font-semibold text-zinc-950 dark:text-zinc-50">AI Code Editor</strong>{' '}
                  و Pull محافظت‌شده در یک محیط یکپارچه قرار دارد.
                </p>
              </div>

              {/* Flagship discoverability shortcuts */}
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-zinc-950 dark:text-zinc-100">
                    قابلیت‌های کلیدی پیشرفته (شروع سریع)
                  </h3>
                  <span className="text-xs text-zinc-500 dark:text-zinc-400">
                    دسترسی مستقیم
                  </span>
                </div>

                <div className="border-t border-b border-zinc-200 dark:border-white/[0.08] divide-y divide-zinc-200 dark:divide-white/[0.08]">
                  {[
                    {
                      target: 'code_editor' as AppSectionTarget,
                      icon: Code2,
                      title: 'AI Code Editor داخلی',
                      meta: 'Ctrl+P · Diff خط‌به‌خط · پیش‌نمایش زنده',
                      desc: 'ویرایش مستقیم فایل‌های پروژه با دستیار هوش مصنوعی، تب‌بندی و دانلود ZIP.',
                    },
                    {
                      target: 'browser_test' as AppSectionTarget,
                      icon: Globe,
                      title: 'تست مرورگر زنده و ریسپانسیو',
                      meta: 'موبایل ۳۹۰px · تبلت ۷۶۸px · دسکتاپ',
                      desc: 'بررسی چیدمان، اسکرول افقی و ارسال مستقیم خطاهای ظاهری به لیست ایرادات.',
                    },
                    {
                      target: 'settings' as AppSectionTarget,
                      icon: Settings,
                      title: 'استخر نامحدود کلیدهای API',
                      meta: 'Failover خودکار · اجرای همزمان چند مدل',
                      desc: 'افزودن کلید از سرویس‌های مختلف و جایگزینی خودکار هنگام محدودیت مصرف.',
                    },
                  ].map((feat) => {
                    const FeatIcon = feat.icon;
                    return (
                      <button
                        key={feat.target}
                        type="button"
                        onClick={() => jumpToSection(feat.target)}
                        className="w-full min-h-[56px] py-3.5 px-2.5 flex items-center justify-between gap-3 text-right rounded-lg hover:bg-zinc-50 dark:hover:bg-white/[0.03] transition-colors duration-200 cursor-pointer group"
                      >
                        <div className="flex items-start gap-3 min-w-0">
                          <FeatIcon className="w-4 h-4 mt-1 text-emerald-700 dark:text-emerald-400 shrink-0" />
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                              <span className="text-[13.5px] font-semibold text-zinc-950 dark:text-zinc-100">
                                {feat.title}
                              </span>
                              <span className="text-[11px] text-zinc-600 dark:text-zinc-400 tabular-nums">
                                {feat.meta}
                              </span>
                            </div>
                            <p className="text-xs leading-5 text-zinc-600 dark:text-zinc-400">
                              {feat.desc}
                            </p>
                          </div>
                        </div>
                        <ArrowLeft className="w-4 h-4 text-zinc-500 dark:text-zinc-400 group-hover:text-emerald-700 dark:group-hover:text-emerald-400 transition-transform duration-200 group-hover:-translate-x-0.5 shrink-0" />
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-3">
                <h3 className="text-sm font-semibold text-zinc-950 dark:text-zinc-100">
                  چرخه کامل کار در یک نگاه
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-0 sm:gap-4 border-t border-zinc-200 dark:border-white/[0.08] pt-4">
                  {[
                    { step: '۰۱', label: 'کلون ریپازیتوری', sub: 'دانلود + تاریخچه ۲ کامیت قبلی' },
                    { step: '۰۲', label: 'ایده‌پردازی و نقشه راه', sub: 'فازبندی و پرامپت اجرایی' },
                    { step: '۰۳', label: 'کد ادیتور و تست مرورگر', sub: 'ویرایش محلی، Diff و پیش‌نمایش' },
                    { step: '۰۴', label: 'Pull ایمن و نقد کد', sub: 'Clean Code و ممیزی نهایی' },
                  ].map((item) => (
                    <div
                      key={item.step}
                      className="py-2.5 sm:py-0 border-b sm:border-b-0 border-zinc-200/70 dark:border-white/[0.06] last:border-b-0 space-y-1"
                    >
                      <div className="text-xs font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400">
                        {item.step}
                      </div>
                      <div className="text-[13px] font-semibold text-zinc-950 dark:text-zinc-100">
                        {item.label}
                      </div>
                      <div className="text-xs text-zinc-600 dark:text-zinc-400 leading-5">
                        {item.sub}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {section === 'sections' && (
            <div className="divide-y divide-zinc-200 dark:divide-white/[0.08] -my-2">
              {APP_SECTIONS.map((item) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.id}
                    className="py-4 flex flex-col sm:flex-row sm:items-start justify-between gap-4"
                  >
                    <div className="space-y-2 min-w-0 flex-1">
                      <div className="flex items-center gap-2.5">
                        <Icon className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                        <h3 className="text-sm font-semibold text-zinc-950 dark:text-zinc-100">
                          {item.title}
                        </h3>
                      </div>
                      <p className="text-xs leading-6 text-zinc-700 dark:text-zinc-300 max-w-2xl">
                        {item.summary}
                      </p>
                      <ul className="space-y-1 text-xs text-zinc-600 dark:text-zinc-400 list-disc pr-5 leading-6">
                        {item.capabilities.map((cap) => (
                          <li key={cap}>{cap}</li>
                        ))}
                      </ul>
                    </div>

                    <button
                      type="button"
                      onClick={() => jumpToSection(item.id)}
                      className="inline-flex items-center justify-center gap-1.5 w-full sm:w-auto min-h-[44px] sm:min-h-[36px] px-4 rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-transparent hover:bg-zinc-100 dark:hover:bg-white/[0.05] text-xs font-medium text-zinc-900 dark:text-zinc-100 cursor-pointer whitespace-nowrap shrink-0 transition-colors duration-200"
                    >
                      <span>{item.actionLabel || 'رفتن به این بخش'}</span>
                      <ArrowLeft className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {section === 'workflow' && (
            <div className="space-y-5">
              <p className="text-xs leading-6 text-zinc-600 dark:text-zinc-400">
                اگر برای اولین‌بار وارد masirSaz شده‌اید، این ترتیب کوتاه‌ترین راه برای گرفتن بهترین نتیجه بدون از دست دادن هیچ تغییری است:
              </p>
              <div className="divide-y divide-zinc-200 dark:divide-white/[0.08] border-t border-b border-zinc-200 dark:border-white/[0.08]">
                {WORKFLOW_STEPS.map((st) => (
                  <div key={st.title} className="py-3.5 flex items-start gap-3">
                    <span className="font-mono tabular-nums text-xs font-semibold text-emerald-700 dark:text-emerald-400 mt-1 shrink-0">
                      {st.num}.
                    </span>
                    <div className="space-y-1 min-w-0">
                      <h3 className="text-sm font-semibold text-zinc-950 dark:text-zinc-100">
                        {st.title}
                      </h3>
                      <p className="text-xs leading-6 text-zinc-700 dark:text-zinc-300">
                        {st.desc}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
              <div className="flex items-start gap-2.5 text-xs leading-6 text-zinc-700 dark:text-zinc-300">
                <RefreshCw className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-1" />
                <span>
                  نکته: کنار عنوان هر بخش آیکون <strong className="text-zinc-950 dark:text-zinc-50">«؟»</strong> برای توضیح کوتاه همان قسمت قرار دارد.
                </span>
              </div>
            </div>
          )}

          {section === 'ai' && (
            <div className="space-y-6">
              <div className="space-y-2 pb-5 border-b border-zinc-200 dark:border-white/[0.08]">
                <h3 className="text-sm font-semibold text-zinc-950 dark:text-zinc-100">
                  هوش مصنوعی دقیقاً به چه اطلاعاتی دسترسی دارد؟
                </h3>
                <p className="text-xs leading-6 text-zinc-700 dark:text-zinc-300">
                  در تمام بخش‌ها (AI Code Editor، گفتگو، نقد کامل، ممیزی نهایی، نقشه راه و ایده‌پردازی)، هوش مصنوعی از روی{' '}
                  <strong className="text-zinc-950 dark:text-zinc-50">آخرین نسخه کد پروژه</strong>{' '}
                  پاسخ می‌دهد:
                </p>
                <ul className="text-xs leading-6 space-y-1.5 list-disc pr-5 text-zinc-600 dark:text-zinc-300">
                  <li>درخت کامل فایل‌های ریپازیتوری و فهرست آخرین کامیت‌ها</li>
                  <li>محتوای واقعی فایل‌های کلیدی، فایل بازشده در کد ادیتور و فایل‌هایی که نام می‌برید</li>
                  <li>جزئیات ایده‌های شماره‌گذاری‌شده، مراحل نقشه راه، نقد Clean Code، ایرادات و آخرین گزارش Pull</li>
                  <li>بررسی خودکار تازگی کد هنگام باز بودن کد ادیتور یا وجود تغییر محلی متوقف می‌شود</li>
                </ul>
              </div>

              <div className="space-y-3">
                <h3 className="text-sm font-semibold text-zinc-950 dark:text-zinc-100">
                  سرویس‌های هوش مصنوعی پشتیبانی‌شده
                </h3>
                <div className="divide-y divide-zinc-200 dark:divide-white/[0.08] border-t border-b border-zinc-200 dark:border-white/[0.08] text-xs">
                  {[
                    { name: 'Gemini سرور (پیش‌فرض)', note: 'بدون نیاز به کلید شخصی؛ سوییچ خودکار به gemini-3.5-flash-lite در صورت محدودیت مصرف' },
                    { name: 'Gemini (کلید شخصی)', note: 'کلید Google AI Studio شما (پیش‌فرض: gemini-3.5-flash-lite)' },
                    { name: 'OpenAI / Claude', note: 'پشتیبانی از مدل‌های فعال و انتخاب دستی نام مدل' },
                    { name: 'OpenRouter / DeepSeek / Groq', note: 'مدل‌های رایگان و سریع با قابلیت همگام‌سازی لیست مدل‌ها' },
                    { name: 'Vercel AI Gateway / Cerebras / SambaNova / Custom HTTPS', note: 'کارت‌های آماده HTTPS برای استخر چند کلید' },
                  ].map((p) => (
                    <div key={p.name} className="py-3 flex flex-col sm:flex-row sm:items-baseline justify-between gap-1 sm:gap-4">
                      <span className="font-semibold text-zinc-950 dark:text-zinc-100 shrink-0">
                        {p.name}
                      </span>
                      <span className="text-zinc-600 dark:text-zinc-400 leading-5 sm:text-left">
                        {p.note}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <h3 className="text-sm font-semibold text-zinc-950 dark:text-zinc-100">
                  استفاده همزمان از چند کلید API
                </h3>
                <ul className="text-xs leading-6 space-y-1.5 list-disc pr-5 text-zinc-700 dark:text-zinc-300">
                  <li>
                    <strong className="text-zinc-950 dark:text-zinc-50">پشتیبان خودکار (Failover):</strong>{' '}
                    اگر یک کلید به محدودیت 429 یا خطا بخورد، خودکار سراغ کلید بعدی می‌رود.
                  </li>
                  <li>
                    <strong className="text-zinc-950 dark:text-zinc-50">مشاوره ترکیبی (Synthesize):</strong>{' '}
                    از چند کلید همزمان نظر می‌گیرد و پاسخ نهایی یکپارچه می‌سازد.
                  </li>
                  <li>
                    در چت‌ها می‌توانید اسکرین‌شات را با <strong className="font-mono text-zinc-950 dark:text-zinc-50">Ctrl+V</strong> بچسبانید یا فایل PDF/کد پیوست کنید.
                  </li>
                </ul>
              </div>
            </div>
          )}

          {section === 'security' && (
            <div className="space-y-6">
              <div className="pb-5 border-b border-zinc-200 dark:border-white/[0.08] flex items-start gap-3">
                <ShieldCheck className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
                <div className="space-y-1.5 text-xs leading-6">
                  <div className="font-semibold text-sm text-zinc-950 dark:text-zinc-50">
                    امنیت تغییرات، کلیدها و حساب کاربری
                  </div>
                  <p className="text-zinc-700 dark:text-zinc-300">
                    گیت‌هاب اصلی شما دست‌نخورده می‌ماند (هیچ Push خودکاری وجود ندارد). ویرایش‌های AI Code Editor فقط روی کلون محلی اعمال می‌شوند و Pull در صورت وجود تغییر محلی بدون تأیید شما اجرا نمی‌شود. کلیدهای API و توکن گیت‌هاب صرفاً در مرورگر خودتان ذخیره می‌شوند و فایل‌های ZIP خروجی شامل فایل‌های محرمانه محیطی (<span className="font-mono">.env</span>) یا <span className="font-mono">.git</span> نیستند.
                  </p>
                </div>
              </div>

              <div className="space-y-3">
                <div className="flex items-center gap-2 text-sm font-semibold text-zinc-950 dark:text-zinc-100">
                  <HelpCircle className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                  <span>سؤالات پرتکرار</span>
                </div>
                <div className="divide-y divide-zinc-200 dark:divide-white/[0.08] border-t border-b border-zinc-200 dark:border-white/[0.08]">
                  {FAQ_ITEMS.map((item) => (
                    <div key={item.q} className="py-3.5 space-y-1">
                      <h4 className="text-xs font-semibold text-zinc-950 dark:text-zinc-100">
                        {item.q}
                      </h4>
                      <p className="text-xs leading-6 text-zinc-700 dark:text-zinc-300">
                        {item.a}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-6 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] sm:pb-3 border-t border-zinc-200 dark:border-white/[0.08] flex items-center justify-between gap-3 shrink-0 bg-white dark:bg-[#101012]">
          <span className="text-xs text-zinc-600 dark:text-zinc-400">
            برای بستن راهنما می‌توانید کلید <kbd className="font-mono text-zinc-900 dark:text-zinc-200">Esc</kbd> را فشار دهید.
          </span>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] sm:min-h-[36px] px-5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold cursor-pointer whitespace-nowrap transition-colors duration-200"
          >
            متوجه شدم
          </button>
        </div>
      </div>
    </div>
  );
}
