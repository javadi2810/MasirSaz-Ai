'use client';

import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Bot,
  CheckCircle2,
  Code2,
  FolderGit2,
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

interface SiteGuideModalProps {
  open: boolean;
  onClose: () => void;
  onNavigateTab: (tab: ActiveTab) => void;
  onOpenCodeEditor?: () => void;
}

type GuideSectionId = 'overview' | 'sections' | 'workflow' | 'ai' | 'security';

const GUIDE_TABS: Array<{ id: GuideSectionId; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'overview', label: 'معرفی و هدف', icon: Sparkles },
  { id: 'sections', label: 'همه بخش‌ها', icon: ListChecks },
  { id: 'workflow', label: 'آموزش گام‌به‌گام', icon: CheckCircle2 },
  { id: 'ai', label: 'هوش مصنوعی', icon: Bot },
  { id: 'security', label: 'امنیت و نکات', icon: ShieldCheck },
];

type AppSectionCard = {
  id: ActiveTab | 'code_editor';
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
      'با کلیک روی دکمه «کد ادیتور» کنار نشان masirSaz در نوار پیمایش، کل نوار به یک ادیتور کد قابل تغییر اندازه با پنل چت هوش مصنوعی تبدیل می‌شود که به تمام بخش‌های پروژه دسترسی دارد.',
    capabilities: [
      'مرورگر فایل، تب‌های متعدد کد، شماره‌گذاری خطوط، ذخیره با Ctrl+S و بازگشت به HEAD',
      'تیک‌خوردن خودکار فایل بازشده در زمینه چت برای پرسش و ویرایش دقیق همان بخش',
      'دکمه «مشاهده تغییرات» (مقایسه خط‌به‌خط / Diff)، دانلود تکی فایل یا ZIP کل نسخه ویرایش‌شده',
      'اجرای مستقیم پرامپت‌های نقشه راه، پشتیبانی از چند کلید همزمان و رعایت اصول Clean Code طبیعی',
    ],
    actionLabel: 'باز کردن کد ادیتور',
  },
  {
    id: 'repo',
    title: 'ریپازیتوری (کلون امن، دانلود کامیت‌ها و Pull محافظت‌شده)',
    icon: FolderGit2,
    summary:
      'لینک ریپازیتوری عمومی یا خصوصی گیت‌هاب را متصل می‌کند؛ Push مستقیم به گیت‌هاب انجام نمی‌شود، ولی می‌توانید روی کلون محلی ادیت بزنید، نسخه ۲ کامیت قبلی را دانلود کنید و قبل از Pull هشدار پاک‌شدن تغییرات را ببینید.',
    capabilities: [
      'کلون اولیه و Pull محافظت‌شده (در صورت وجود تغییر محلی، هشدار ریسک و گزینه دانلود ZIP می‌دهد)',
      'دانلود فایل‌های تکی یا آرشیو ZIP از HEAD و ۲ کامیت قبلی + نسخه ویرایش‌شده فعلی',
      'مشاهده درخت فایل‌ها و خواندن محتوای واقعی فایل‌های متنی',
      'گیت‌هاب اصلی دست‌نخورده می‌ماند؛ Push نهایی را خودتان با جایگزینی فایل دانلودشده انجام می‌دهید',
    ],
  },
  {
    id: 'ideas',
    title: 'ایده‌ها (طراحی و ارزیابی قبل از اجرا)',
    icon: Lightbulb,
    summary:
      'ایده‌های پروژه را به‌صورت شماره‌گذاری‌شده ثبت و اولویت‌بندی کنید و قبل از اضافه کردن هر ایده جدید، با هوش مصنوعی ارزیابی کنید که آیا به درد پروژه می‌خورد یا نه.',
    capabilities: [
      'گفتگو و ایده‌پردازی تخصصی قبل از ثبت (ارزش، ریسک، تناسب فنی)',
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
      'چک‌لیست تیک‌زدنی با محاسبه درصد پیشرفت واقعی',
      'دکمه «اجرا در کد ادیتور» برای ارسال مستقیم پرامپت مرحله به دستیار ویرایش کد',
      'چت اختصاصی روی هر مرحله برای اصلاح یا ساده‌تر کردن آن',
      'افزودن/ویرایش دستی مراحل، فیلتر بر اساس ایده و خروجی JSON / Markdown',
    ],
  },
  {
    id: 'review',
    title: 'نقد و بررسی (کیفیت کد، Clean Code و ممیزی نهایی)',
    icon: ScanSearch,
    summary:
      'کل کد پروژه را از نگاه یک بازبین ارشد نقد می‌کند، تمیزی و خوانایی کد (Clean Code و شبیه کد انسان بودن) را می‌سنجد، ایرادات واقعی را با راه‌حل و پرامپت رفع لیست می‌کند و ممیزی نهایی آمادگی انتشار می‌دهد.',
    capabilities: [
      'نقد کامل کد (Clean Code، خوانایی، ساختار طبیعی بدون ردپای ماشینی، معماری و اولویت بعدی)',
      'لیست ایرادات با شدت بحرانی/بالا/متوسط/کم، پرامپت رفع و چت روی هر ایراد',
      'ممیزی نهایی «آیا پروژه‌ام تکمیل شده؟» با امتیازدهی ستاره‌ای و موارد جامانده',
      'گفتگوی آزاد نقد و بررسی (با پیوست عکس/فایل) و دکمه یک‌کلیکه «افزودن به ایرادات»',
    ],
  },
  {
    id: 'design',
    title: 'طراحی و استایل (نقد و بازطراحی کامپوننت‌ها)',
    icon: Palette,
    summary:
      'هر صفحه، بخش، کامپوننت یا فایل CSS ریپازیتوری را جداگانه انتخاب کنید تا هوش مصنوعی استایل آن را نقد کند، پرامپت مدرن‌سازی آماده کپی بسازد و در صورت تمایل پیش‌نویس کد جدید ارائه دهد.',
    capabilities: [
      'مرور، جستجو و فیلتر فایل‌ها (همه، صفحات، کامپوننت، استایل) + مشاهده کد اصلی',
      'نقد دقیق استایل و UI/UX هر فایل با امتیاز و لیست مشکلات',
      'تولید پرامپت آماده کپی و پیام کامیت برای استایل‌دهی یا بازطراحی دلخواه',
      'پیش‌نویس کد جدید، مقایسه کنار هم و دانلود محلی (بدون هیچ Push خودکار روی گیت‌هاب)',
    ],
  },
  {
    id: 'chat',
    title: 'گفتگو با AI (هم‌فکر کامل پروژه)',
    icon: MessageSquare,
    summary:
      'یک دستیار معماری و محصول که به آخرین نسخه کد (شامل تغییرات محلی)، همه ایده‌ها، نقشه راه کامل، نقد و ایرادات و گزارش‌های Pull متصل است و درباره کل پروژه پاسخ دقیق و مستند می‌دهد.',
    capabilities: [
      'دسترسی به کل ساختار و فایل‌های اصلی/مرتبط آخرین نسخه ریپازیتوری',
      'آگاهی از توضیحات کامل ایده‌ها، مراحل نقشه راه، ایرادات و ممیزی نهایی',
      'پشتیبانی از ارسال یا چسباندن (Ctrl+V) اسکرین‌شات، PDF و فایل متنی/کد',
      'پیشنهاد گام بعدی، پیام کامیت و ارجاع به فایل‌های واقعی بررسی‌شده',
    ],
  },
  {
    id: 'settings',
    title: 'تنظیمات (استخر چند کلید، مدل‌ها، بکاپ و حساب کاربری)',
    icon: Settings,
    summary:
      'مدیریت استخر چند کلید API (Failover و مشاوره ترکیبی)، سرویس‌های جدید رایگان، توکن گیت‌هاب، حالت تاریک/روشن، پشتیبان‌گیری JSON و دانلود ZIP سورس برنامه.',
    capabilities: [
      'پشتیبانی از Gemini، OpenAI، Claude، OpenRouter، DeepSeek، Groq، Vercel AI Gateway، Cerebras و SambaNova',
      'استخر چند کلید همزمان با دکمه «تست همه»، حالت پشتیبان خودکار (Failover) و مشاوره ترکیبی (Synthesize)',
      'خروجی و بازیابی کامل همه پروژه‌ها، چت‌ها و تیک‌ها به‌صورت JSON',
      'دانلود مستقیم ZIP تمیز از آخرین کدهای پروژه (بدون فایل‌های محرمانه)',
    ],
  },
];

const WORKFLOW_STEPS = [
  {
    title: '۱. وارد حساب کاربری شوید (اختیاری) و ریپازیتوری را کلون کنید',
    desc: 'می‌توانید به‌صورت مهمان کار کنید یا با دکمه «ورود / عضویت» حساب شخصی بسازید تا پروژه‌هایتان جداگانه ذخیره شوند. سپس در تب «ریپازیتوری» لینک گیت‌هاب را کلون کنید.',
  },
  {
    title: '۲. ایده‌هایتان را ثبت کنید و نقشه راه بسازید',
    desc: 'در تب «ایده‌ها» اول هدف و ایده‌های جدید را با AI بسنجید، سپس با یک کلیک نقشه راه فازبندی‌شده همراه با فایل‌های مرتبط، پرامپت دقیق و پیام کامیت تولید کنید.',
  },
  {
    title: '۳. در AI Code Editor کد را ویرایش و بررسی کنید',
    desc: 'روی دکمه «کد ادیتور» کنار نشان masirSaz (یا «اجرا در کد ادیتور» روی مراحل نقشه راه) بزنید. فایل‌ها را دستی یا با کمک دستیار AI ویرایش کنید و با دکمه «مشاهده تغییرات» Diff خط‌به‌خط بگیرید.',
  },
  {
    title: '۴. فایل ویرایش‌شده را دانلود و روی گیت‌هاب Push کنید',
    desc: 'از داخل کد ادیتور یا بخش دانلود کامیت‌ها در تب «ریپازیتوری»، فایل تکی یا کل ZIP را دانلود کرده، جایگزین پروژه محلی خود کنید و خودتان روی گیت‌هاب Push بزنید.',
  },
  {
    title: '۵. Pull ایمن بزنید تا پیشرفت و نقد کد به‌روز شوند',
    desc: 'دکمه Pull در صورت وجود تغییرات محلی جلوی پاک‌شدن تصادفی را می‌گیرد و هشدار ریسک می‌دهد؛ همچنین Pull خودکار هنگام باز بودن کد ادیتور متوقف است. بعد از Push و Pull تمیز، مراحل و ایرادات بررسی می‌شوند.',
  },
  {
    title: '۶. نقد Clean Code، گفتگوی آزاد و ممیزی نهایی',
    desc: 'در تب «نقد و بررسی»، کیفیت و طبیعی بودن کد (Clean Code) را بررسی کنید، درباره هر موضوع خاص سؤال بپرسید و با ممیزی نهایی از آمادگی انتشار پروژه مطمئن شوید.',
  },
];

const FAQ_ITEMS = [
  {
    q: 'آیا MasirSaz به‌صورت خودکار روی گیت‌هاب من Push می‌کند؟',
    a: 'خیر. هیچ Push خودکاری به گیت‌هاب انجام نمی‌شود. ویرایش‌ها داخل AI Code Editor فقط روی نسخه محلی سرور اعمال می‌شوند تا شما ابتدا Diff را ببینید، فایل یا ZIP را دانلود کنید و خودتان در گیت‌هاب Push بزنید.',
  },
  {
    q: 'اگر در حال ویرایش کد دکمه Pull را بزنم تغییرات پاک می‌شوند؟',
    a: 'خیر، به‌صورت تصادفی پاک نمی‌شوند. هنگام باز بودن کد ادیتور Pull خودکار متوقف است و اگر تغییر محلی داشته باشید، دکمه Pull با هشدار ریسک متوقف می‌شود و اول گزینه دانلود ZIP می‌دهد. تنها در صورت تیک‌زدن پذیرش ریسک، بازنویسی انجام می‌شود.',
  },
  {
    q: 'چطور کدهای ۲ کامیت قبلی یا نسخه ویرایش‌شده را دانلود کنم؟',
    a: 'در تب «ریپازیتوری» بخش «آخرین کامیت‌ها و دانلود» قرار دارد که HEAD و ۲ کامیت قبلی را با امکان دانلود تکی فایل‌ها و دانلود ZIP کامل هر کامیت نمایش می‌دهد. همچنین نسخه ویرایش‌شده فعلی از داخل کد ادیتور و همین بخش قابل دانلود است.',
  },
  {
    q: 'حساب کاربری و کلیدهای API کجا ذخیره می‌شوند؟',
    a: 'در حالت مهمان پروژه‌ها در مرورگر ذخیره می‌شوند و اگر حساب کاربری بسازید، پروژه‌ها به‌صورت ایزوله با رمز عبور هش‌شده برای همان حساب نگه‌داری می‌شوند. کلیدهای API و توکن گیت‌هاب هر کاربر همچنان فقط در مرورگر خودش (localStorage) می‌مانند.',
  },
  {
    q: 'چطور از چند کلید هوش مصنوعی به‌طور همزمان استفاده کنم؟',
    a: 'در تب «تنظیمات» می‌توانید چند کلید از Gemini، Groq، OpenRouter، DeepSeek، Vercel AI Gateway، Cerebras، SambaNova، OpenAI و Claude را به استخر کلیدها اضافه کنید و با «تست همه»، بین حالت پشتیبان خودکار (Failover) و مشاوره ترکیبی (Synthesize) جابه‌جا شوید.',
  },
  {
    q: 'اگر ریست سرور اتفاق بیفتد اطلاعاتم از بین می‌رود؟',
    a: 'پروژه‌ها، ایده‌ها، تیک‌ها و چت‌ها در مرورگر (یا حساب کاربری شما) می‌مانند و می‌توانید از تنظیمات بکاپ JSON هم بگیرید. فایل‌های ریپازیتوری کلون‌شده روی فضای موقت سرور هستند؛ پس اگر تغییرات محلی دارید قبل از خروج ZIP دانلود کنید.',
  },
];

export function SiteGuideModal({
  open,
  onClose,
  onNavigateTab,
  onOpenCodeEditor,
}: SiteGuideModalProps) {
  const [section, setSection] = useState<GuideSectionId>('overview');

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  const jumpToSection = (id: ActiveTab | 'code_editor') => {
    if (id === 'code_editor') {
      if (onOpenCodeEditor) onOpenCodeEditor();
      onClose();
      return;
    }
    onNavigateTab(id);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="site-guide-title"
    >
      <div
        className="fixed inset-0 bg-black/60 backdrop-blur-[2px]"
        onClick={onClose}
        aria-hidden="true"
      />

      <div className="relative z-10 w-full max-w-4xl max-h-[88vh] flex flex-col rounded-2xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#18181b] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 sm:px-6 py-4 border-b border-slate-200 dark:border-white/[0.08] flex items-center justify-between gap-4 shrink-0 bg-slate-50/70 dark:bg-white/[0.03]">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-600 dark:bg-[#00d294] text-white dark:text-[#09090b] font-semibold flex items-center justify-center shrink-0">
              <BookOpen className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2
                id="site-guide-title"
                className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-50 truncate"
              >
                راهنمای کامل «masirSaz»
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                معرفی هدف، AI Code Editor، Pull محافظت‌شده، دانلود کامیت‌ها، چند کلید همزمان و امنیت
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="بستن راهنما"
            className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-200/60 dark:hover:bg-white/[0.06] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="px-4 sm:px-6 py-2.5 border-b border-slate-200 dark:border-white/[0.08] flex items-center gap-1.5 overflow-x-auto shrink-0">
          {GUIDE_TABS.map((t) => {
            const Icon = t.icon;
            const active = section === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setSection(t.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-emerald-600 dark:bg-[#00d294] text-white dark:text-[#09090b] font-semibold'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/[0.06]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto px-5 sm:px-6 py-5 space-y-6 text-sm leading-7 text-slate-700 dark:text-slate-300">
          {section === 'overview' && (
            <div className="space-y-6">
              <div className="rounded-xl border border-emerald-500/30 dark:border-[#00d294]/30 bg-emerald-50/70 dark:bg-[#00d294]/[0.06] p-5 space-y-2.5">
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-50">
                  masirSaz دقیقاً چیکار می‌کند؟
                </h3>
                <p>
                  <strong>masirSaz</strong> یک میز کار فارسی و هوشمند برای برنامه‌ریزی، نقد Clean Code و ویرایش عملی پروژه‌های نرم‌افزاری است. همه چیز از کلون ریپازیتوری گیت‌هاب و دانلود ۲ کامیت قبلی تا ایده‌پردازی، نقشه راه، <strong>AI Code Editor (شبیه VS Code)</strong> و Pull محافظت‌شده در یک محیط یکپارچه کنار هم قرار دارند.
                </p>
              </div>

              <div className="space-y-2.5">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  قابلیت‌های کلیدی جدید و هدف اصلی
                </h3>
                <ul className="space-y-2 list-disc pr-5">
                  <li>
                    <strong>AI Code Editor داخلی (شبیه VS Code):</strong> با دکمه «کد ادیتور» کنار نشان masirSaz باز می‌شود، عرض آن قابل تغییر است و به همه فایل‌ها و بخش‌های سایت دسترسی دارد.
                  </li>
                  <li>
                    <strong>محافظت از تغییرات هنگام Pull:</strong> Pull خودکار حین ویرایش کد متوقف می‌شود و Pull دستی تا قبل از تأیید ریسک و پیشنهاد دانلود ZIP اجازه بازنویسی کدهای ویرایش‌شده را نمی‌دهد.
                  </li>
                  <li>
                    <strong>دانلود تاریخچه ۲ کامیت قبلی و نسخه ویرایش‌شده:</strong> از داخل تب ریپازیتوری می‌توانید هر فایل یا کل ZIP نسخه فعلی و ۲ کامیت قبلی را مستقیم دانلود کنید.
                  </li>
                  <li>
                    <strong>نقد Clean Code و کدنویسی طبیعی:</strong> گزارش نقد و کد تولیدی طوری تنظیم شده‌اند که کدها تمیز، خوانا و شبیه دست‌خط برنامه‌نویس انسانی باشند.
                  </li>
                  <li>
                    <strong>استخر چند کلید همزمان و حساب کاربری:</strong> اتصال همزمان چند کلید API (پشتیبان خودکار یا مشاوره ترکیبی) و امکان عضویت برای جداسازی پروژه‌های هر کاربر.
                  </li>
                </ul>
              </div>

              <div className="space-y-3">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  چرخه کامل کار در یک نگاه
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  {[
                    { step: '۱', label: 'کلون ریپازیتوری', sub: 'دانلود + تاریخچه ۲ کامیت قبلی' },
                    { step: '۲', label: 'ایده‌پردازی و نقشه راه', sub: 'فازبندی و پرامپت اجرایی' },
                    { step: '۳', label: 'AI Code Editor و Diff', sub: 'ویرایش محلی، دانلود و Push' },
                    { step: '۴', label: 'Pull ایمن و نقد کد', sub: 'Clean Code و ممیزی نهایی' },
                  ].map((item) => (
                    <div
                      key={item.step}
                      className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-slate-50/70 dark:bg-white/[0.03] p-3.5 space-y-1"
                    >
                      <div className="text-xs font-mono font-bold text-emerald-600 dark:text-[#00d294]">
                        گام {item.step}
                      </div>
                      <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {item.label}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {item.sub}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {section === 'sections' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {APP_SECTIONS.map((item) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.id}
                    className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-slate-50/60 dark:bg-[#09090b]/40 p-4 flex flex-col justify-between gap-3"
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-lg bg-emerald-600/15 dark:bg-[#00d294]/15 text-emerald-700 dark:text-[#00d294] border border-emerald-500/25 dark:border-[#00d294]/25 flex items-center justify-center shrink-0">
                          <Icon className="w-4 h-4" />
                        </div>
                        <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                          {item.title}
                        </h3>
                      </div>
                      <p className="text-xs leading-6 text-slate-600 dark:text-slate-300">
                        {item.summary}
                      </p>
                      <ul className="space-y-1 text-xs text-slate-600 dark:text-slate-400 list-disc pr-4 leading-6">
                        {item.capabilities.map((cap) => (
                          <li key={cap}>{cap}</li>
                        ))}
                      </ul>
                    </div>

                    <button
                      type="button"
                      onClick={() => jumpToSection(item.id)}
                      className="inline-flex items-center justify-center gap-1.5 w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-white/[0.1] bg-white dark:bg-[#09090b] hover:border-emerald-500/60 dark:hover:border-[#00d294]/60 text-xs font-medium text-slate-800 dark:text-slate-200 cursor-pointer transition-colors"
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
            <div className="space-y-4">
              <p className="text-xs text-slate-600 dark:text-slate-400">
                اگر برای اولین‌بار وارد masirSaz شده‌اید، این ترتیب کوتاه‌ترین راه برای گرفتن بهترین نتیجه بدون از دست دادن هیچ تغییری است:
              </p>
              <div className="space-y-3">
                {WORKFLOW_STEPS.map((st) => (
                  <div
                    key={st.title}
                    className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-slate-50/60 dark:bg-[#09090b]/40 p-4 space-y-1"
                  >
                    <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      {st.title}
                    </h3>
                    <p className="text-xs leading-6 text-slate-600 dark:text-slate-300">
                      {st.desc}
                    </p>
                  </div>
                ))}
              </div>
              <div className="rounded-xl border border-emerald-500/25 dark:border-[#00d294]/25 bg-emerald-50/50 dark:bg-[#00d294]/[0.05] p-4 flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300">
                <RefreshCw className="w-4 h-4 text-emerald-600 dark:text-[#00d294] shrink-0 mt-0.5" />
                <span>
                  نکته حرفه‌ای: هر زمان خواستید توضیح کوتاهِ هر بخش خاص را ببینید، کنار عنوان همان بخش آیکون <strong>«؟»</strong> قرار دارد.
                </span>
              </div>
            </div>
          )}

          {section === 'ai' && (
            <div className="space-y-5">
              <div className="space-y-2">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  هوش مصنوعی دقیقاً به چه اطلاعاتی دسترسی دارد؟
                </h3>
                <p className="text-xs leading-6 text-slate-600 dark:text-slate-300">
                  در تمام بخش‌ها (AI Code Editor، گفتگو، نقد کامل، چت نقد، ممیزی نهایی، نقشه راه، ایده‌پردازی و اصلاح مرحله/ایراد)، هوش مصنوعی از روی <strong>آخرین نسخه کد پروژه</strong> پاسخ می‌دهد:
                </p>
                <ul className="text-xs leading-6 space-y-1.5 list-disc pr-5 text-slate-600 dark:text-slate-300">
                  <li>درخت کامل فایل‌های ریپازیتوری (تا ۵٬۰۰۰ فایل اسکن و ۲٬۵۰۰ تا ۴٬۰۰۰ فایل نمایش بسته به مدل) و لیست آخرین کامیت‌ها</li>
                  <li>محتوای واقعی فایل‌های کلیدی، فایل بازشده در کد ادیتور و فایل‌هایی که نام می‌برید (تا ۹۰۰٬۰۰۰ کاراکتر در Gemini، ۵۵۰٬۰۰۰ در Claude، ۳۶۰٬۰۰۰ در OpenAI و ۲۲۰٬۰۰۰ در سرویس‌های Custom)</li>
                  <li>جزئیات کامل ایده‌های شماره‌گذاری‌شده، مراحل نقشه راه، نقد Clean Code، ایرادات باز/حل‌شده، ممیزی نهایی و آخرین گزارش Pull</li>
                  <li>بررسی خودکار تازگی کد از گیت‌هاب هر ۹۰ ثانیه؛ <strong>این بررسی و Pull خودکار هنگام باز بودن کد ادیتور یا وجود تغییر محلی متوقف می‌شود</strong> تا هیچ کدی پاک نشود</li>
                </ul>
              </div>

              <div className="space-y-2">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  سرویس‌های هوش مصنوعی پشتیبانی‌شده
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                  {[
                    { name: 'Gemini سرور (پیش‌فرض)', note: 'بدون نیاز به کلید شخصی؛ با سوییچ خودکار به gemini-3.5-flash-lite در صورت محدودیت مصرف' },
                    { name: 'Gemini (کلید شخصی)', note: 'کلید Google AI Studio شما (پیش‌فرض: gemini-3.5-flash-lite)' },
                    { name: 'OpenAI (ChatGPT)', note: 'پشتیبانی از مدل‌های فعال مثل gpt-6-luna، gpt-5.4-mini و gpt-6.1-sol' },
                    { name: 'Anthropic (Claude)', note: 'پشتیبانی از مدل‌های فعال مثل claude-sonnet-5-6 و claude-haiku-5-5' },
                    { name: 'OpenRouter / DeepSeek / Groq', note: 'مدل‌های رایگان و اقتصادی مثل openrouter/free، deepseek-flash و openai/gpt-oss-120b' },
                    { name: 'Vercel AI Gateway / Cerebras / SambaNova', note: 'کارت‌های آماده HTTPS با Base URL خودکار و مدل پیش‌فرض فعال برای استخر چند کلید' },
                  ].map((p) => (
                    <div
                      key={p.name}
                      className="rounded-lg border border-slate-200 dark:border-white/[0.08] bg-slate-50/60 dark:bg-[#09090b]/40 p-3 space-y-0.5"
                    >
                      <div className="font-semibold text-slate-900 dark:text-slate-100">{p.name}</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 leading-5">{p.note}</div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  استفاده همزمان از چند کلید API
                </h3>
                <ul className="text-xs leading-6 space-y-1 list-disc pr-5 text-slate-600 dark:text-slate-300">
                  <li><strong>پشتیبان خودکار (Failover):</strong> اگر یک کلید به محدودیت 429 یا خطا بخورد، خودکار سراغ کلید بعدی می‌رود.</li>
                  <li><strong>مشاوره ترکیبی (Synthesize):</strong> از چند کلید همزمان نظر می‌گیرد و پاسخ نهایی یکپارچه می‌سازد.</li>
                  <li>در چت‌ها می‌توانید اسکرین‌شات را با <strong>Ctrl+V</strong> بچسبانید یا فایل PDF/کد پیوست کنید؛ در چت نقد هم دکمه <strong>«افزودن به ایرادات»</strong> کنار پیام ظاهر می‌شود.</li>
                </ul>
              </div>
            </div>
          )}

          {section === 'security' && (
            <div className="space-y-5">
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-50/60 dark:bg-emerald-950/20 p-4 flex items-start gap-3">
                <ShieldCheck className="w-5 h-5 text-emerald-600 dark:text-[#00d294] shrink-0 mt-0.5" />
                <div className="space-y-1 text-xs leading-6">
                  <div className="font-bold text-emerald-800 dark:text-emerald-300">
                    امنیت تغییرات، کلیدها و حساب کاربری
                  </div>
                  <p className="text-slate-700 dark:text-slate-300">
                    گیت‌هاب اصلی شما کاملاً امن می‌ماند (هیچ Push خودکاری وجود ندارد). ویرایش‌های AI Code Editor فقط روی کلون محلی اعمال می‌شوند و Pull در صورت وجود تغییر محلی بدون تأیید ریسک شما اجرا نمی‌شود. کلیدهای API و توکن گیت‌هاب صرفاً در مرورگر خودتان ذخیره می‌شوند، رمز عبور حساب‌ها هش می‌شود و فایل‌های ZIP خروجی هیچ‌کدام از فایل‌های محرمانه محیطی (`.env`) یا `.git` را شامل نمی‌شوند.
                  </p>
                </div>
              </div>

              <div className="space-y-3">
                <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-slate-100">
                  <HelpCircle className="w-4 h-4 text-emerald-600 dark:text-[#00d294]" />
                  <span>سؤالات پرتکرار</span>
                </div>
                {FAQ_ITEMS.map((item) => (
                  <div
                    key={item.q}
                    className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-slate-50/60 dark:bg-[#09090b]/40 p-4 space-y-1"
                  >
                    <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                      {item.q}
                    </h4>
                    <p className="text-xs leading-6 text-slate-600 dark:text-slate-300">
                      {item.a}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 sm:px-6 py-3 border-t border-slate-200 dark:border-white/[0.08] bg-slate-50/70 dark:bg-white/[0.03] flex items-center justify-between gap-3 shrink-0">
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            برای بستن راهنما می‌توانید کلید Esc را فشار دهید.
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-emerald-600 dark:bg-[#00d294] hover:opacity-90 text-white dark:text-[#09090b] text-xs font-semibold cursor-pointer"
          >
            متوجه شدم
          </button>
        </div>
      </div>
    </div>
  );
}
