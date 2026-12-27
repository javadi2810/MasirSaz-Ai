import { NextRequest, NextResponse } from '@/lib/server/nextServerShim';
import { buildRepoContext } from '@/lib/server/gitService';
import {
  formatBackendScanForAI,
  scanRepoBackendConnections,
} from '@/lib/server/backendScanner';
import {
  extractAIConfigFromRequest,
  parseJsonFromAI,
  runAIText,
  type ChatMessageInput,
} from '@/lib/server/aiService';
import { headersToRecord, jsonError } from '@/lib/server/http';
import { formatEditorSkillsContext } from '@/lib/editorSkills';
import {
  formatBackendAnalysisContext,
  formatFullIdeasContext,
  formatFullRoadmapContext,
} from '@/lib/server/projectContext';
import { detectProjectStack, formatStackRuleForPrompt } from '@/lib/server/stackDetector';
import type { EditorSkillItem } from '@/types';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  try {
    const config = extractAIConfigFromRequest(headersToRecord(req.headers), body?.aiConfig);
    const projectName = String(body?.projectName || 'پروژه').slice(0, 120);
    const ideas = String(body?.ideas || '').slice(0, 8000);
    const ideaItems = Array.isArray(body?.ideaItems) ? body.ideaItems.slice(0, 60) : [];
    const roadmap = body?.roadmap || null;
    const backendAnalysis = body?.backendAnalysis || null;
    const editorSkills = Array.isArray(body?.editorSkills)
      ? (body.editorSkills.slice(0, 60) as EditorSkillItem[])
      : [];
    const repoId = typeof body?.repoId === 'string' && body.repoId.trim() ? body.repoId.trim() : undefined;
    const history = Array.isArray(body?.history)
      ? (body.history as ChatMessageInput[]).slice(-20)
      : [];

    if (history.length === 0) {
      return NextResponse.json({ error: 'پیامی برای ارسال وجود ندارد.' }, { status: 400 });
    }

    const latestUserText =
      [...history].reverse().find((m) => m.role === 'user')?.content || '';

    const [scan, repoCtx] = await Promise.all([
      repoId ? scanRepoBackendConnections(repoId).catch(() => null) : Promise.resolve(null),
      buildRepoContext(repoId, {
        queryText: [
          'api route backend server database auth env middleware storage',
          latestUserText,
          ...history.slice(-3).map((m) => String(m.content || '').slice(0, 400)),
        ].join(' '),
        deep: Boolean(repoId),
        provider: config.provider,
        autoSync: false,
      }),
    ]);

    if (repoId && repoCtx.missing) {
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
      userText: [ideas, latestUserText].join('\n'),
      repoText: repoCtx.text,
      referencedFiles: repoCtx.referencedFiles,
      backendStack: scan?.stack || (Array.isArray(backendAnalysis?.stack) ? backendAnalysis.stack : undefined),
    });
    const skillsCtx = formatEditorSkillsContext(editorSkills);
    const scanReport = scan ? formatBackendScanForAI(scan) : '';
    const fullBackend = formatBackendAnalysisContext(backendAnalysis);
    const fullIdeas = formatFullIdeasContext(ideaItems).slice(0, 4000);
    const fullRoadmap = formatFullRoadmapContext(roadmap).slice(0, 4000);

    const systemInstruction = `تو دستیار ارشد، صمیمی و بسیار صبور بک‌اند برای پروژه «${projectName}» هستی.
مخاطب تو **اصلاً بک‌اند بلد نیست**! او فقط می‌خواهد خیلی ساده، شفاف و بدون تعارف بفهمد:
- چه چیزهایی الان **درست شده و اوکیه**
- چه چیزهایی هنوز **خراب/ناقص/وصل‌نشده** است
- **الان دقیقاً قدم‌به‌قدم چیکار باید بکنه** (با زبان روزمره، بدون اصطلاحات سنگین؛ اگر اسم اصطلاحی مثل .env یا API یا دیتابیس را آوردی، در یک خط ساده توضیح بده یعنی چی!)
- دقیقاً **کدوم کار رو هوش مصنوعی براش انجام می‌ده** و **کدوم کار رو خودش باید دستی انجام بده**.

${formatStackRuleForPrompt(detectedStack)}
${skillsCtx.activeSkillNames.length > 0 ? `اسکیل‌های فعال پروژه: ${skillsCtx.activeSkillNames.join('، ')}` : ''}

قوانین پاسخ:
1. خروجی باید **فقط یک JSON معتبر** باشد (بدون هیچ متن بیرون از JSON):
{
  "reply": "پاسخ خیلی ساده، شفاف، خودمونی و قدم‌به‌قدم به فارسی. اگر کاربر پرسید «الان چیکار کنم؟»، دقیقاً قدم ۱، ۲، ۳ بگو و بگو هر کدام کار هوش مصنوعی است یا کار خود کاربر.",
  "suggestedPrompt": null
}
2. اگر کاربر برای ساخت یا وصل کردن یک بخش بک‌اند نیاز به یک پرامپت آماده دارد تا همان را مستقیم بفرستد توی «AI Code Editor»، می‌توانی \`suggestedPrompt\` را پر کنی:
{
  "title": "عنوان کوتاه پرامپت به فارسی",
  "prompt": "پرامپت دقیق، حرفه‌ای و آماده اجرا در ادیتور منطبق بر استک واقعی پروژه"
}
وگرنه \`suggestedPrompt\` را \`null\` بگذار.
3. فقط به فایل‌ها و endpointهایی استناد کن که واقعاً در گزارش اسکن و کد وجود دارند. چیزی اختراع نکن!

وضعیت تحلیل بک‌اند فعلی:
${fullBackend || 'هنوز تحلیل هوشمند بک‌اند اجرا نشده است؛ بر اساس اسکن مستقیم کد جواب بده.'}
${scanReport ? `\nگزارش اسکن مستقیم کد:\n${scanReport}` : ''}

ایده‌ها:
${fullIdeas}

نقشه راه:
${fullRoadmap}

کد واقعی ریپازیتوری:
${repoCtx.text}`;

    const raw = await runAIText({
      config,
      systemInstruction,
      messages: history.map((m) => ({
        role: m.role === 'assistant' ? 'assistant' : 'user',
        content: String(m.content || '').slice(0, 6000),
        attachments: m.attachments,
      })),
      jsonMode: true,
    });

    let reply = raw.trim();
    let suggestedPrompt: { title: string; prompt: string } | null = null;
    try {
      const parsed = parseJsonFromAI<{
        reply?: unknown;
        suggestedPrompt?: { title?: unknown; prompt?: unknown } | null;
      }>(raw);
      if (parsed && typeof parsed.reply === 'string' && parsed.reply.trim()) {
        reply = parsed.reply.trim();
      }
      if (
        parsed?.suggestedPrompt &&
        typeof parsed.suggestedPrompt === 'object' &&
        typeof parsed.suggestedPrompt.prompt === 'string' &&
        parsed.suggestedPrompt.prompt.trim()
      ) {
        suggestedPrompt = {
          title: String(parsed.suggestedPrompt.title || 'اجرای این کار در کد ادیتور').trim().slice(0, 120),
          prompt: parsed.suggestedPrompt.prompt.trim().slice(0, 8000),
        };
      }
    } catch {
      reply = raw.trim();
    }

    return NextResponse.json({
      reply,
      suggestedPrompt,
      referencedFiles: repoCtx.referencedFiles,
    });
  } catch (err) {
    return jsonError(400, err);
  }
}
