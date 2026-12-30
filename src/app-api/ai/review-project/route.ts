import { NextRequest, NextResponse } from '@/lib/server/nextServerShim';
import { buildRepoContext } from '@/lib/server/gitService';
import { getRepoWorkingTreeChanges } from '@/lib/server/repoEditorService';
import { auditRepoCode, formatCodeAuditForAI } from '@/lib/server/codeAuditor';
import {
  extractAIConfigFromRequest,
  parseJsonFromAI,
  runAITextWithMeta,
} from '@/lib/server/aiService';
import { headersToRecord, jsonError } from '@/lib/server/http';
import {
  formatBackendAnalysisContext,
  formatDesignReviewsContext,
  formatFullGoalsContext,
  formatFullIdeasContext,
  formatFullRoadmapContext,
  formatMonetizationContext,
  formatSyncReportContext,
} from '@/lib/server/projectContext';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));

  try {
    const config = extractAIConfigFromRequest(headersToRecord(req.headers), body?.aiConfig);
    const projectName = String(body?.projectName || 'پروژه').slice(0, 120);
    const mainGoal = String(body?.mainGoal || '').slice(0, 4000);
    const ideas = String(body?.ideas || '').slice(0, 10000);
    const goals = Array.isArray(body?.goals) ? body.goals.slice(0, 40) : [];
    const ideaItems = Array.isArray(body?.ideaItems) ? body.ideaItems.slice(0, 100) : [];
    const roadmap = body?.roadmap || null;
    const monetization = body?.monetization || null;
    const backendAnalysis = body?.backendAnalysis || null;
    const designReviews = body?.designReviews || null;
    const lastSyncReport = body?.lastSyncReport || null;
    const repoId = typeof body?.repoId === 'string' && body.repoId.trim() ? body.repoId.trim() : undefined;
    const existingIssues = Array.isArray(body?.existingIssues)
      ? body.existingIssues.slice(0, 50)
      : [];

    const fullGoals = formatFullGoalsContext(goals);
    const fullIdeas = formatFullIdeasContext(ideaItems);
    const fullRoadmap = formatFullRoadmapContext(roadmap);
    const fullMonetization = formatMonetizationContext(monetization);
    const fullBackendAnalysis = backendAnalysis ? formatBackendAnalysisContext(backendAnalysis) : '';
    const fullDesignReviews = formatDesignReviewsContext(designReviews);
    const syncSummary = formatSyncReportContext(lastSyncReport);

    let hasCodeContext = false;
    let repoCtx: Awaited<ReturnType<typeof buildRepoContext>> | null = null;
    let codeAuditReport = '';
    let localEditsSummary = '';
    let staticFindingsCount = 0;

    if (repoId) {
      const searchKeywords = [
        mainGoal,
        ideas,
        ideaItems.map((i: { title?: string }) => i.title || '').join(' '),
        Array.isArray(monetization?.blockers) ? monetization.blockers.join(' ') : '',
      ]
        .filter(Boolean)
        .join(' ');

      const [ctx, codeAudit, localChanges] = await Promise.all([
        buildRepoContext(repoId, {
          queryText: searchKeywords,
          deep: true,
          provider: config.provider,
          autoSync: false,
        }),
        auditRepoCode(repoId).catch(() => null),
        getRepoWorkingTreeChanges(repoId, { skipHeadHash: true }).catch(() => ({
          modifiedFiles: [] as Array<{ path: string; status: string }>,
          isGitRepo: false,
        })),
      ]);

      if (!ctx.missing) {
        hasCodeContext = true;
        repoCtx = ctx;
        if (codeAudit) {
          codeAuditReport = formatCodeAuditForAI(codeAudit);
          staticFindingsCount = codeAudit.findings.length;
        }
        if (localChanges.modifiedFiles.length > 0) {
          localEditsSummary = `فایل‌های دارای ویرایش محلی (انجام‌شده در AI Code Editor روی دیسک):\n${localChanges.modifiedFiles
            .map((f) => `- [${f.status}] ${f.path}`)
            .join('\n')}`;
        }
      }
    }

    const identityLabel =
      hasCodeContext && repoCtx?.repoIdentity?.owner && repoCtx?.repoIdentity?.repo
        ? `${repoCtx.repoIdentity.owner}/${repoCtx.repoIdentity.repo}`
        : repoId || projectName;

    const systemInstruction = hasCodeContext
      ? `تو یک بازبین ارشد کد (Staff Code Reviewer)، معمار نرم‌افزار و استراتژیست محصول سخت‌گیر و صادق هستی.
وظیفه تو این است که **فقط** پروژه «${projectName}» (فضای کاری/مخزن فعال: \`${identityLabel}\`) را **به‌صورت کاملاً یکپارچه و جامع** نقد و بررسی کنی؛ یعنی علاوه بر خواندن **تک‌تک فایل‌های واقعی** و **گزارش اسکن استاتیک قطعی**، باید این بخش‌ها را با هم تطبیق دهی:
- **هدف اصلی پروژه** (آیا ساختار و امکانات فعلی واقعاً کاربر را به هدف اصلی می‌رسانند؟)
- **ایده‌های ثبت‌شده** (کدام ایده‌ها درست اجرا شده‌اند، کدام‌ها ناقص یا پرریسکند و کدام‌ها هنوز پیاده‌سازی نشده‌اند؟)
- **نقشه راه پروژه** (آیا مراحل انجام‌شده با وضعیت واقعی فایل‌ها می‌خواند؟ چه شکافی بین نقشه راه و پیاده‌سازی وجود دارد؟)
- **درآمدزایی، تجربه کاربری موبایل، کیفیت Clean Code و امنیت** (بدون کامنت‌های مصنوعی، توابع شلوغ یا نقاط کور هوش مصنوعی).

خروجی فقط یک JSON معتبر بدون هیچ متن اضافه بیرون از JSON باشد:
{
  "critique": {
    "overview": "نقد جامع و صریح فارسی از کل پروژه، هماهنگی کد با هدف، ایده‌ها و نقشه راه (۵ تا ۸ جمله)",
    "strengths": ["نقطه قوت واقعی ۱", "نقطه قوت واقعی ۲"],
    "weaknesses": ["نقطه ضعف ساختاری یا شکاف بین هدف/ایده و کد ۱", "نقطه ضعف ۲"],
    "architectureNotes": "تحلیل فنی معماری فایل‌ها، APIها، مدیریت داده و کیفیت کد (۳ تا ۶ جمله)",
    "nextPriority": "مهم‌ترین اقدامی که باید همین الان انجام شود در ۱ تا ۲ جمله"
  },
  "issues": [
    {
      "id": "issue-1",
      "title": "عنوان دقیق ایراد",
      "severity": "critical",
      "category": "امنیت | معماری | هدف و محصول | نقشه راه | دسترسی AI | عملکرد | رابط کاربری | موبایل | کیفیت کد | تطبیق با ایده",
      "whyProblem": "توضیح دقیق به فارسی که چرا این بخش مشکل دارد و چه اثری روی هدف کاربر می‌گذارد",
      "solution": "راه‌حل فنی دقیق و گام‌به‌گام به فارسی",
      "targetFiles": ["مسیر واقعی فایل یا خالی اگر مربوط به طرح است"],
      "prompt": "پرامپت حرفه‌ای و کامل برای رفع همین ایراد با کدنویسی تمیز و طبیعی",
      "commitMessage": "fix: short conventional commit message",
      "status": "open"
    }
  ]
}
قوانین:
1. مقدار \`severity\` فقط یکی از \`critical\`, \`high\`, \`medium\`, \`low\` باشد.
2. بین ۶ تا ۱۵ ایراد واقعی، مهم و مستند برگردان (مرتب‌شده از بحرانی‌ترین).
3. ایرادات قبلی با \`status: "resolved"\` را اگر هنوز مشکلی ندارند دوباره باز نکن.`
      : `تو یک معمار ارشد نرم‌افزار، مشاور استراتژی محصول و بازبین دقیق نقشه راه هستی.
این پروژه هنوز به کد یا ریپازیتوری گیت‌هاب متصل نشده است (فاز **ایده‌پردازی، هدف‌گذاری و طراحی نقشه راه از صفر**).
وظیفه تو نقد صریح، عمیق و کاربردی **هدف اصلی، ایده‌ها و نقشه راه پروژه «${projectName}»** است تا قبل از نوشتن خط اول کد، نقاط ضعف، ریسک‌های فنی، ابهام‌های محصول، کمبود مراحل حیاتی و اولویت‌بندی نادرست کاملاً روشن و برطرف شوند!

مواردی که باید دقیقاً بررسی کنی:
1. **شفافیت و واقع‌بینی هدف اصلی**: آیا کاربر مخاطب، ارزش پیشنهادی و معیار موفقیت را روشن کرده است؟
2. **انسجام و کیفیت ایده‌ها**: آیا ایده‌ها با هدف هم‌راستا هستند؟ کدام ایده‌ها زیادی مبهم، تکراری یا غیرضروری در نسخه اول (MVP) هستند؟
3. **دقت و مرحله‌به‌مرحله بودن نقشه راه**: آیا ترتیب فازها درست است؟ آیا مراحل حیاتی مثل معماری داده، احراز هویت/امنیت، تجربه موبایل، تست و استقرار جا افتاده‌اند؟
4. **پیشنهاد مسیر شروع پیاده‌سازی**: دقیقا با چه فایل‌ها و چه ساختار اولیه‌ای کاربر باید کار را شروع کند؟

خروجی فقط یک JSON معتبر بدون هیچ متن اضافه بیرون از JSON باشد:
{
  "critique": {
    "overview": "نقد جامع، صریح و سازنده از هدف، ایده‌ها و نقشه راه این پروژه و آمادگی آن برای شروع کدنویسی (۵ تا ۸ جمله)",
    "strengths": ["نقطه قوت واقعی در هدف یا ایده‌ها"],
    "weaknesses": ["ابهام، ریسک یا جای خالی مهم در هدف/ایده/نقشه راه"],
    "architectureNotes": "پیشنهاد معماری و ساختار فنی مناسب برای شروع تمیز و حرفه‌ای همین وب‌سایت از صفر (۳ تا ۶ جمله)",
    "nextPriority": "مهم‌ترین اصلاح یا گام بعدی که قبل از کدنویسی باید انجام شود (۱ تا ۲ جمله)"
  },
  "issues": [
    {
      "id": "plan-issue-1",
      "title": "عنوان دقیق ایراد یا شکاف در هدف/ایده/نقشه راه",
      "severity": "high",
      "category": "هدف و محصول | نقشه راه | معماری | تطبیق با ایده | تجربه کاربری | امنیت | MVP | درآمدزایی",
      "whyProblem": "چرا این شکاف یا ابهام باعث اتلاف وقت یا خطا در پیاده‌سازی می‌شود",
      "solution": "اصلاح دقیق و قابل انجام در هدف، ایده یا مرحله نقشه راه",
      "targetFiles": [],
      "prompt": "پرامپت آماده و دقیق برای اصلاح همین بخش یا پیاده‌سازی گام اول در ادیتور",
      "commitMessage": "docs: clarify project plan and roadmap scope",
      "status": "open"
    }
  ]
}
قوانین:
1. مقدار \`severity\` فقط یکی از \`critical\`, \`high\`, \`medium\`, \`low\` باشد.
2. بین ۵ تا ۱۲ نقد واقعی و کاربردی برگردان (بدون تعارف و کاملاً متناسب با متن همین پروژه).
3. اگر هدف یا نقشه راه هنوز خالی یا خیلی کوتاه است، این موضوع را به عنوان ایراد بحرانی ثبت کن و دقیقاً بگو چه چیزهایی باید مشخص شوند.`;

    const userPrompt = [
      `نام پروژه: ${projectName}`,
      hasCodeContext
        ? `حالت نقد: نقد ترکیبی (کد + هدف + ایده‌ها + نقشه راه) — هویت: ${identityLabel}`
        : 'حالت نقد: نقد طرح از صفر (هدف + ایده‌ها + نقشه راه — بدون نیاز به گیت‌هاب)',
      mainGoal.trim() ? `هدف اصلی پروژه:\n${mainGoal}` : 'هدف اصلی هنوز وارد نشده است.',
      `اهداف کلیدی پروژه:\n${fullGoals}`,
      localEditsSummary,
      codeAuditReport,
      ideas.trim() ? `یادداشت و استراتژی کلی کاربر:\n${ideas}` : '',
      `لیست کامل ایده‌های ساختاریافته:\n${fullIdeas}`,
      `نقشه راه فعلی پروژه:\n${fullRoadmap}`,
      `وضعیت تحلیل درآمدزایی و پول‌سازی:\n${fullMonetization}`,
      fullBackendAnalysis ? `وضعیت اتصالات بک‌اند و API:\n${fullBackendAnalysis}` : '',
      `نقدها و پیش‌نویس‌های بخش طراحی و استایل:\n${fullDesignReviews}`,
      syncSummary,
      existingIssues.length > 0
        ? `ایرادات قبلی ثبت‌شده:\n${JSON.stringify(
            existingIssues.map((i: { id?: string; title?: string; status?: string }) => ({
              id: i.id,
              title: i.title,
              status: i.status,
            }))
          )}`
        : '',
      hasCodeContext && repoCtx ? `کد و ساختار واقعی فایل‌ها:\n${repoCtx.text}` : '',
    ]
      .filter(Boolean)
      .join('\n\n==================\n\n');

    const result = await runAITextWithMeta({
      config,
      systemInstruction,
      messages: [{ role: 'user', content: userPrompt }],
      jsonMode: true,
      allowCouncil: true,
      timeoutMs: 55_000,
    });

    const parsed = parseJsonFromAI<{
      critique?: {
        overview?: string;
        strengths?: string[];
        weaknesses?: string[];
        architectureNotes?: string;
        nextPriority?: string;
      };
      issues?: unknown[];
    }>(result.text);

    if (!parsed?.critique || !Array.isArray(parsed.issues)) {
      throw new Error('خروجی نقد و بررسی کامل نبود. لطفاً دوباره امتحان کنید.');
    }

    return NextResponse.json({
      critique: {
        ...parsed.critique,
        reviewedAt: new Date().toISOString(),
        referencedFiles: repoCtx?.referencedFiles || [],
      },
      issues: parsed.issues,
      headCommitHash: repoCtx?.headCommitHash,
      referencedFiles: repoCtx?.referencedFiles || [],
      analysisMode: hasCodeContext ? 'code_and_plan' : 'plan_only',
      modelsUsed: result.modelsUsed,
      attempts: result.attempts,
      coverage: hasCodeContext && repoCtx
        ? {
            totalFiles: repoCtx.totalFiles ?? 0,
            loadedFiles: repoCtx.referencedFiles.length,
            truncatedFiles: repoCtx.truncatedFiles || [],
            omittedCount: repoCtx.omittedFiles?.length || 0,
            staticFindingsCount,
          }
        : undefined,
      repoIdentity: repoCtx?.repoIdentity,
    });
  } catch (err) {
    return jsonError(400, err);
  }
}

