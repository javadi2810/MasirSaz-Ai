import { NextRequest, NextResponse } from '@/lib/server/nextServerShim';
import { buildRepoContext } from '@/lib/server/gitService';
import {
  extractAIConfigFromRequest,
  parseJsonFromAI,
  runAIText,
} from '@/lib/server/aiService';
import { headersToRecord, jsonError } from '@/lib/server/http';
import { formatEditorSkillsContext } from '@/lib/editorSkills';
import { detectProjectStack, formatStackRuleForPrompt } from '@/lib/server/stackDetector';
import type {
  DesignAuditCategory,
  DesignAuditIssue,
  DesignResponsiveAudit,
  EditorSkillItem,
  PriorityLevel,
} from '@/types';

export const runtime = 'nodejs';

const VALID_CATEGORIES = new Set<DesignAuditCategory>([
  'anti_slop',
  'responsive',
  'typography_color',
  'motion',
  'discoverability',
]);
const VALID_SEVERITIES = new Set<PriorityLevel>(['critical', 'high', 'medium', 'low']);

function clampScore(val: unknown, fallback = 3): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(1, Math.min(5, Math.round(n * 10) / 10));
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  try {
    const config = extractAIConfigFromRequest(headersToRecord(req.headers), body?.aiConfig);
    const projectName = String(body?.projectName || 'پروژه').slice(0, 120);
    const mainGoal = String(body?.mainGoal || '').slice(0, 4000);
    const ideas = String(body?.ideas || '').slice(0, 6000);
    const editorSkills = Array.isArray(body?.editorSkills)
      ? (body.editorSkills.slice(0, 60) as EditorSkillItem[])
      : [];
    const repoId = typeof body?.repoId === 'string' && body.repoId.trim() ? body.repoId.trim() : undefined;

    if (!repoId) {
      return NextResponse.json(
        {
          error:
            'برای بررسی واقعی استایل، ظاهر و رسپانسیو صفحات، ابتدا ریپازیتوری را از تب «ریپازیتوری» کلون کنید.',
        },
        { status: 400 }
      );
    }

    const skillsCtx = formatEditorSkillsContext(editorSkills);
    const repoCtx = await buildRepoContext(repoId, {
      queryText: 'tailwind css style layout responsive mobile header sidebar nav modal animation motion theme dark light font typography',
      deep: true,
      provider: config.provider,
      autoSync: false,
    });

    if (repoCtx.missing) {
      return NextResponse.json(
        {
          error:
            'فایل‌های این ریپازیتوری روی سرور یافت نشد. لطفاً از تب «ریپازیتوری» دوباره کلون یا Pull کنید.',
          repoMissing: true,
        },
        { status: 404 }
      );
    }

    const detectedStack = detectProjectStack({
      userText: [projectName, mainGoal, ideas].join('\n'),
      repoText: repoCtx.text,
      referencedFiles: repoCtx.referencedFiles,
    });

    const systemInstruction = `تو یک طراح مهندسی ارشد (Staff Design Engineer) و متخصص Anti-AI-Slop، طراحی لوکس و تجربه کاربری رسپانسیو هستی.
وظیفه تو ممیزی **دقیق، صادقانه و عملی** ظاهر، استایل‌دهی، رسپانسیو موبایل/تبلت/دسکتاپ، انیمیشن‌ها و کشف‌پذیری ابزارهای پروژه «${projectName}» **فقط از روی کد واقعی فایل‌ها** است.

${formatStackRuleForPrompt(detectedStack)}

${skillsCtx.activeSkillNames.length > 0 ? `اسکیل‌های طراحی فعال متصل‌شده به پروژه: ${skillsCtx.activeSkillNames.join('، ')}\n- در ممیزی و در متن \`prompt\` رفع هر مشکل، از استانداردهای همین اسکیل‌ها استفاده کن!` : '- استانداردهای Anti-AI-Slop، کنتراست WCAG AA، سیستم توکن رنگی (CSS custom properties) و فضای سفید سخاوتمندانه را مبنا قرار بده.'}

۵ محور ممیزی که باید دقیق بررسی کنی:
1. \`anti_slop\`: نشانه‌های طراحی جنریک هوش مصنوعی (گرادینت بنفش/نئونی شلوغ، کارت تو در توی بی‌دلیل، بج‌باران و ایموجی اضافه، سایه‌ها و بوردرهای نامنظم، شلوغی بصری).
2. \`responsive\`: رسپانسیو واقعی در موبایل، تبلت و دسکتاپ! آیا وقتی صفحه کوچک می‌شود قابلیتی حذف/خراب/قطع می‌شود؟ آیا دکمه‌ها لمسی (≥44px) و اسکرول افقی بدون باگ است؟ آیا موبایل خلوت و چشم‌نواز مانده؟
3. \`typography_color\`: سلسله‌مراتب تایپوگرافی، فاصله‌گذاری (Whitespace)، کنتراست متن در حالت روشن/تاریک، پالت کنترل‌شده (60-30-10) و توازن بصری RTL/LTR.
4. \`motion\`: انیمیشن‌ها و ریزتعامل‌های لوکس (hover، باز/بسته‌شدن مودال و تب، انتقال نرم با \`transform\`/\`opacity\`, احترام به \`prefers-reduced-motion\`).
5. \`discoverability\`: وقتی کاربر تازه‌وارد وارد سایت می‌شود، همان لحظه می‌فهمد چیکار باید بکند و چه ابزارهای خفنی در سایت هست؟ بدون اینکه صفحه شلوغ شود!

قوانین خروجی:
- فقط یک JSON معتبر بدون هیچ متن بیرون از JSON برگردان:
{
  "overallScore": 3.5,
  "visualScore": 3.5,
  "responsiveScore": 3.0,
  "motionScore": 3.0,
  "summary": "جمع‌بندی صریح و ساده فارسی از ظاهر فعلی سایت، چقدر حرفه‌ای/غیرهوش‌مصنوعی به نظر می‌رسد و مهم‌ترین ایراد رسپانسیو یا استایل چیست (۳ تا ۵ جمله)",
  "strengths": ["نقطه قوت واقعی طراحی یا رسپانسیو ۱", "نقطه قوت ۲"],
  "issues": [
    {
      "id": "design-1",
      "title": "عنوان دقیق مشکل ظاهری، رسپانسیو یا انیمیشن",
      "category": "anti_slop" | "responsive" | "typography_color" | "motion" | "discoverability",
      "severity": "critical" | "high" | "medium" | "low",
      "whyProblem": "توضیح ساده و واقعی به فارسی که این مشکل چه اثری روی حس لوکس یا تجربه کاربر در موبایل/دسکتاپ می‌گذارد",
      "fixSummary": "دقیقاً چه تغییری باید انجام شود تا هم خلوت و لوکس شود و هم همه قابلیت‌ها سالم بمانند",
      "targetFiles": ["مسیر واقعی فایل از ریپازیتوری"],
      "prompt": "پرامپت کامل و آماده اجرا در AI Code Editor دقیقاً بر اساس استک واقعی پروژه (${detectedStack.join(', ') || 'استک واقعی'}) و اسکیل‌های فعال برای اصلاح همین بخش"
    }
  ]
}
- امتیازها از ۱ تا ۵ باشند.
- بین ۵ تا ۱۰ مورد واقعی، مستند به فایل‌های واقعی ریپازیتوری و مرتب‌شده از مهم‌ترین برگردان.
- هیچ فایل یا کلاسی که در کد وجود ندارد اختراع نکن.`;

    const userPrompt = [
      `پروژه: ${projectName}`,
      mainGoal.trim() ? `هدف اصلی سایت:\n${mainGoal}` : '',
      ideas.trim() ? `توضیحات/ایده‌ها:\n${ideas.slice(0, 2000)}` : '',
      skillsCtx.text ? skillsCtx.text : '',
      `کد واقعی ریپازیتوری:\n${repoCtx.text}`,
    ]
      .filter(Boolean)
      .join('\n\n==================\n\n');

    const raw = await runAIText({
      config,
      systemInstruction,
      messages: [{ role: 'user', content: userPrompt }],
      jsonMode: true,
      timeoutMs: 40_000,
    });

    const parsed = parseJsonFromAI<Record<string, unknown>>(raw);
    const seed = Date.now().toString(36);
    const issues: DesignAuditIssue[] = Array.isArray(parsed?.issues)
      ? parsed.issues
          .slice(0, 14)
          .map((item: unknown, idx: number): DesignAuditIssue | null => {
            if (!item || typeof item !== 'object') return null;
            const row = item as Record<string, unknown>;
            const title = String(row.title || '').trim();
            if (!title) return null;
            const rawCat = String(row.category || 'anti_slop').toLowerCase() as DesignAuditCategory;
            const category: DesignAuditCategory = VALID_CATEGORIES.has(rawCat) ? rawCat : 'anti_slop';
            const rawSev = String(row.severity || 'medium').toLowerCase() as PriorityLevel;
            const severity: PriorityLevel = VALID_SEVERITIES.has(rawSev) ? rawSev : 'medium';
            return {
              id: String(row.id || `design_${seed}_${idx + 1}`),
              title,
              category,
              severity,
              whyProblem: String(row.whyProblem || '').trim(),
              fixSummary: String(row.fixSummary || '').trim(),
              targetFiles: Array.isArray(row.targetFiles)
                ? row.targetFiles.map((f) => String(f || '').trim()).filter(Boolean).slice(0, 8)
                : [],
              prompt: String(row.prompt || '').trim(),
              done: false,
            };
          })
          .filter((x): x is DesignAuditIssue => x !== null)
      : [];

    if (issues.length === 0 && !parsed?.summary) {
      throw new Error('خروجی تحلیل استایل و رسپانسیو کامل نبود. لطفاً دوباره امتحان کنید.');
    }

    const audit: DesignResponsiveAudit = {
      overallScore: clampScore(parsed?.overallScore, 3),
      visualScore: clampScore(parsed?.visualScore, 3),
      responsiveScore: clampScore(parsed?.responsiveScore, 3),
      motionScore: clampScore(parsed?.motionScore, 3),
      summary: String(parsed?.summary || '').trim(),
      strengths: Array.isArray(parsed?.strengths)
        ? parsed.strengths.map((s) => String(s || '').trim()).filter(Boolean).slice(0, 8)
        : [],
      activeSkillsUsed: skillsCtx.activeSkillNames,
      detectedStack,
      issues,
      analyzedAt: new Date().toISOString(),
      commitHash: repoCtx.headCommitHash,
      referencedFiles: repoCtx.referencedFiles,
    };

    return NextResponse.json({ audit });
  } catch (err) {
    return jsonError(400, err);
  }
}
