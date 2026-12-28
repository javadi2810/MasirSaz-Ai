/**
 * Lightweight stack detection helper that combines user intent (Persian/English keywords)
 * with actual repository signals so AI prompts always target the right framework
 * (e.g. never downgrading React/Next.js requests into plain HTML/CSS).
 */
export function detectProjectStack(input: {
  userText?: string;
  repoText?: string;
  referencedFiles?: string[];
  backendStack?: string[];
}): string[] {
  const user = (input.userText || '').toLowerCase();
  const repo = (input.repoText || '').toLowerCase();
  const files = (input.referencedFiles || []).map((f) => f.toLowerCase());
  const detected = new Set<string>();

  const hasFile = (pattern: RegExp) => files.some((f) => pattern.test(f));

  // Existing backend scanner stack labels come first
  if (Array.isArray(input.backendStack)) {
    for (const s of input.backendStack) {
      const clean = String(s || '').trim();
      if (clean) detected.add(clean);
    }
  }

  // Next.js signals
  if (
    /next\.?js|نکست|نکستی|app router|pages router/.test(user) ||
    hasFile(/(^|\/)next\.config\.(js|mjs|ts|cjs)$/) ||
    /"next"\s*:/.test(repo)
  ) {
    detected.add('Next.js');
    detected.add('React');
  }

  // React signals
  if (
    /\breact\b|ریکت|ری[\s‌]?اکت|ری[\s‌]?اکتی|کامپوننت\s*ری[\s‌]?اکت|jsx|tsx/.test(user) ||
    hasFile(/\.(jsx|tsx)$/) ||
    /"react"\s*:/.test(repo)
  ) {
    detected.add('React');
  }

  // Vite signals
  if (
    /\bvite\b|ویت/.test(user) ||
    hasFile(/(^|\/)vite\.config\.(js|mjs|ts|cjs)$/) ||
    /"vite"\s*:/.test(repo)
  ) {
    detected.add('Vite');
  }

  // Vue / Nuxt / Svelte / Astro
  if (/\bnuxt\b|ناکست/.test(user) || /"nuxt"\s*:/.test(repo)) detected.add('Nuxt');
  if (/\bvue\b|ویو/.test(user) || hasFile(/\.vue$/) || /"vue"\s*:/.test(repo)) detected.add('Vue');
  if (/\bsvelte\b|اسولت/.test(user) || hasFile(/\.svelte$/) || /"svelte"\s*:/.test(repo)) detected.add('Svelte');
  if (/\bastro\b|آسترو/.test(user) || hasFile(/\.astro$/) || /"astro"\s*:/.test(repo)) detected.add('Astro');

  // TypeScript signals
  if (
    /typescript|تایپ[\s‌]?اسکریپت|\bts\b|\btsx\b/.test(user) ||
    hasFile(/(^|\/)tsconfig\.json$|\.tsx?$/) ||
    /"typescript"\s*:/.test(repo)
  ) {
    detected.add('TypeScript');
  }

  // Tailwind CSS signals
  if (
    /tailwind|تیلویند/.test(user) ||
    hasFile(/tailwind\.config/) ||
    /"tailwindcss"\s*:/.test(repo) ||
    /@import\s+["']tailwindcss["']/.test(repo)
  ) {
    detected.add('Tailwind CSS');
  }

  // Animation / motion signals
  if (
    /framer[\s-]?motion|\bmotion\b|gsap|انیمیشن|لوکس/.test(user) ||
    /"framer-motion"\s*:/.test(repo) ||
    /"motion"\s*:/.test(repo)
  ) {
    if (/"framer-motion"\s*:/.test(repo)) detected.add('Framer Motion');
    else if (/"motion"\s*:/.test(repo)) detected.add('Motion');
  }

  // Backend / DB hints
  if (/express|اکسپرس/.test(user) || /"express"\s*:/.test(repo)) detected.add('Express');
  if (/supabase|سوپابیس/.test(user) || /@supabase\//.test(repo)) detected.add('Supabase');
  if (/firebase|فایربیس/.test(user) || /"firebase"\s*:/.test(repo)) detected.add('Firebase');
  if (/prisma|پریسما/.test(user) || /"prisma"\s*:/.test(repo)) detected.add('Prisma');
  if (/drizzle|دریزل/.test(user) || /"drizzle-orm"\s*:/.test(repo)) detected.add('Drizzle');
  if (/postgres|پستگرس|postgresql/.test(user) || /"pg"\s*:/.test(repo)) detected.add('PostgreSQL');
  if (/mongodb|مونگو/.test(user) || /"mongoose"\s*:/.test(repo) || /"mongodb"\s*:/.test(repo)) detected.add('MongoDB');
  if (/node\.?js|نود/.test(user)) detected.add('Node.js');

  // Only add plain HTML/CSS/JS if explicitly requested or no modern JS framework detected AND html/css files exist
  const hasFramework =
    detected.has('Next.js') ||
    detected.has('React') ||
    detected.has('Vue') ||
    detected.has('Nuxt') ||
    detected.has('Svelte') ||
    detected.has('Astro');

  if (!hasFramework && (/\bhtml\b|\bcss\b|اچ[\s‌]?تی[\s‌]?ام[\s‌]?ال|استاتیک/.test(user) || hasFile(/\.html$/))) {
    detected.add('HTML/CSS/JS');
  }

  return Array.from(detected).slice(0, 12);
}

export function formatStackRuleForPrompt(stack: string[]): string {
  if (stack.length === 0) {
    return `قانون تشخیص استک:
- قبل از نوشتن هر مرحله یا پرامپت، هدف کاربر و فایل‌های پروژه را دقیق بررسی کن تا استک واقعی را تشخیص بدهی.
- اگر کاربر کامپوننت React، Next.js، Vue یا TypeScript خواست، **اکیداً ممنوع است** که پرامپت را به HTML/CSS ساده تنزل دهی؛ ساختار واقعی کامپوننت‌ها، هوک‌ها، TypeScript و Tailwind را بنویس.
- اگر کاربر هیچ فریم‌ورکی نگفته و پروژه از صفر است، برای سایت‌های مدرن و داشبورد/اپلیکیشن‌ها از استک استاندارد **React + TypeScript + Tailwind CSS (یا Next.js)** استفاده کن، نه HTML/CSS خام.`;
  }

  const stackList = stack.join(' · ');
  const isModernFramework = stack.some((s) =>
    ['Next.js', 'React', 'Vue', 'Nuxt', 'Svelte', 'Astro'].includes(s)
  );
  const hasNextOrReactOrVite = stack.some((s) =>
    ['Next.js', 'React', 'Vite'].includes(s)
  );

  return [
    `استک فنی قطعی و تشخیص‌داده‌شده پروژه: ${stackList}`,
    isModernFramework
      ? `- **قانون اکید:** تمام مراحل، مسیر فایل‌ها، ساختار کامپوننت‌ها و پرامپت‌ها باید دقیقاً بر اساس همین استک (${stackList}) نوشته شوند. **اکیداً ممنوع است** که پرامپت‌ها را به HTML/CSS/JS ساده تنزل دهی یا فایل‌هایی مثل index.html/style.css جداگانه پیشنهاد بدهی.`
      : `- تمام مراحل و پرامپت‌ها باید دقیقاً با استک ${stackList} هماهنگ باشند.`,
    hasNextOrReactOrVite
      ? `- **زیرساخت کامل و قابل اجرا (ضد خطای اجرا):** در فاز ۱ / مرحله راه‌اندازی، پرامپت حتماً باید ساخت تمام فایل‌های زیرساختی پروژه را با هم بخواهد: \`.gitignore\`، \`package.json\` با اسکریپت‌های \`dev\`/\`build\`/\`start\` و تمام وابستگی‌های واقعی (بدون نسخه ساختگی)، \`tsconfig.json\`، فایل کانفیگ فریم‌ورک (\`next.config.mjs\` + \`postcss.config.mjs\` + \`app/layout.tsx\` + \`globals.css\` برای Next.js، یا \`vite.config.ts\` + \`src/vite-env.d.ts\` + \`index.html\` + \`src/main.tsx\` برای React/Vite)، سازگاری دقیق Tailwind v3 در برابر v4، و دایرکتیو \`'use client';\` در بالای کامپوننت‌های تعاملی Next.js App Router.`
      : '',
  ]
    .filter(Boolean)
    .join('\n');
}
