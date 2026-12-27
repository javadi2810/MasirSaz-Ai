import { NextRequest, NextResponse } from '@/lib/server/nextServerShim';
import { buildRepoContext } from '@/lib/server/gitService';
import { extractAIConfigFromRequest, parseJsonFromAI, runAIText, type ChatMessageInput } from '@/lib/server/aiService';
import { headersToRecord, jsonError } from '@/lib/server/http';
import { formatEditorSkillsContext } from '@/lib/editorSkills';
import { detectProjectStack, formatStackRuleForPrompt } from '@/lib/server/stackDetector';
import { formatFullGoalsContext } from '@/lib/server/projectContext';
import type { EditorSkillItem } from '@/types';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  try {

    const config = extractAIConfigFromRequest(headersToRecord(req.headers), body?.aiConfig);
    const repoId = typeof body?.repoId === 'string' ? body.repoId : undefined;
    const mainGoal = String(body?.mainGoal || '').slice(0, 8000);
    const goals = Array.isArray(body?.goals) ? body.goals.slice(0, 40) : [];
    const ideas = String(body?.ideas || '').slice(0, 6000);
    const ideaItems = Array.isArray(body?.ideaItems) ? body.ideaItems.slice(0, 60) : [];
    const editorSkills = Array.isArray(body?.editorSkills)
      ? (body.editorSkills.slice(0, 60) as EditorSkillItem[])
      : [];
    const targetStackInput = Array.isArray(body?.targetStack)
      ? body.targetStack.map((x: unknown) => String(x || '').trim()).filter(Boolean)
      : [];
    const stage = body?.stage;
    const phaseTitle = String(body?.phaseTitle || '').slice(0, 200);
    const history = Array.isArray(body?.history)
      ? (body.history as ChatMessageInput[]).slice(-10)
      : [];

    if (!stage || history.length === 0) {
      return NextResponse.json({ error: 'اطلاعات مرحله یا پیام کاربر ارسال نشده است.' }, { status: 400 });
    }

    const skillsCtx = formatEditorSkillsContext(editorSkills);
    const latestMessage = history[history.length - 1]?.content || '';
    const repoCtx = await buildRepoContext(repoId, {
      queryText: `${stage.title || ''} ${stage.description || ''} ${latestMessage}`,
      targetFiles: Array.isArray(stage.targetFiles) ? stage.targetFiles : [],
      deep: true,
      provider: config.provider,
      autoSync: false,
    });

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
      userText: [
        ...targetStackInput,
        mainGoal,
        stage.title || '',
        stage.description || '',
        stage.prompt || '',
        ideas,
        ...history.map((m) => String(m.content || '')),
      ].join('\n'),
      repoText: repoCtx.text,
      referencedFiles: repoCtx.referencedFiles,
    });
    const stackRuleBlock = formatStackRuleForPrompt(detectedStack);
    const goalsContext = goals.length > 0 ? formatFullGoalsContext(goals) : '';

    const normalizedIdeas: Array<{
      id: string;
      number: number;
      title: string;
      description: string;
    }> = ideaItems.map((item: { id?: string; number?: number; title?: string; description?: string }, idx: number) => ({
      id: String(item.id || ''),
      number:
        typeof item.number === 'number' && Number.isInteger(item.number) && item.number > 0
          ? item.number
          : idx + 1,
      title: String(item.title || ''),
      description: String(item.description || ''),
    }));

    const numberedIdeasBlock = normalizedIdeas.length
      ? normalizedIdeas
          .map((i) => `- ایده #${i.number} [id: ${i.id}]: ${i.title}${i.description ? ` — ${i.description}` : ''}`)
          .join('\n')
      : 'ثبت نشده';

    const systemInstruction = `تو یک معمار نرم‌افزار ارشد و طراح محصول (Design Engineer) هستی و در حال گفتگو با کاربر روی یک مرحله خاص از نقشه راه پروژه‌اش هستی.
کاربر ممکن است بگوید این مرحله را تغییر بده، ساده‌تر کن، ابزار دیگری استفاده کن، پرامپتش را لوکس‌تر/رسپانسیوتر کن، یا فقط درباره آن سؤال بپرسد (مثلاً «این بخش رو چطور انجام بدم؟»).

${stackRuleBlock}

${skillsCtx.activeSkillNames.length > 0 ? `اسکیل‌ها و ابزارهای فعال پروژه: ${skillsCtx.activeSkillNames.join('، ')}\n- هنگام به‌روزرسانی پرامپت مرحله‌های UI/طراحی، از دستورالعمل‌های همین اسکیل‌ها استفاده کن و نامشان را در \`skillsUsed\` قرار بده.` : ''}

استاندارد پرامپت‌ها:
- حفظ عینی ریزجزئیات کاربر: هر عدد پیکسلی، فاصله، رنگ، فونت، مکان قرارگیری یا رفتار خاصی که کاربر در هدف اصلی، ایده‌ها یا پیامش گفته را **عیناً بدون گرد کردن یا کلی‌گویی** داخل \`description\`، \`acceptanceCriteria\` و \`prompt\` بیاور.
- Anti-AI-Slop (طراحی لوکس، انسانی، بدون گرادینت بنفش/نئونی جنریک و بدون شلوغی)، تایپوگرافی دقیق و فضای سفید.
- انیمیشن‌های نرم و باوقار (transform/opacity + prefers-reduced-motion) هرجا مفید است.
- رسپانسیو واقعی بدون حذف یا خراب‌شدن هیچ قابلیت روی موبایل/تبلت/دسکتاپ، خلوت و قابل‌فهم برای کاربر تازه‌وارد.
- همیشه تفکیک کن: \`aiTask\` (هوش مصنوعی چیکار می‌کنه) و \`userTask\` (خود کاربر به زبان خیلی ساده دقیقاً باید چیکار کنه).

خروجی باید فقط یک JSON معتبر باشد با این ساختار دقیق:
{
  "reply": "پاسخ صمیمی، ساده، دقیق و کاربردی به فارسی برای کاربر",
  "shouldUpdate": true,
  "updatedStage": {
    "title": "عنوان به‌روزشده مرحله",
    "description": "توضیح کامل به‌روزشده مرحله",
    "priority": "critical | high | medium | low",
    "aiTask": "هوش مصنوعی در این مرحله دقیقاً چه کاری انجام می‌دهد",
    "userTask": "کاربر دقیقاً چه کار دستی یا بررسی ساده‌ای باید انجام دهد",
    "stackTags": ["React", "Tailwind CSS"],
    "skillsUsed": ["نام اسکیل فعال در صورت استفاده"],
    "relatedIdeaNumbers": [1],
    "relatedIdeaIds": ["idea_id_1"],
    "acceptanceCriteria": ["معیار بررسی اول", "معیار بررسی دوم"],
    "targetFiles": ["مسیرهای واقعی فایل‌ها مطابق استک"],
    "prompt": "پرامپت حرفه‌ای، کامل و منطبق بر استک واقعی پروژه آماده کپی",
    "commitMessage": "پیام کامیت کوتاه و استاندارد به‌روزشده"
  }
}
اگر این مرحله به ایده‌های شماره‌گذاری‌شده پروژه مربوط است، \`relatedIdeaNumbers\` و \`relatedIdeaIds\` را حفظ کن یا اگر کاربر خواست مرتبط/نامرتبط کن.
اگر کاربر فقط سؤال پرسید و تغییری نخواست، \`shouldUpdate: false\` و \`updatedStage: null\` برگردان.`;

    const contextHeader = [
      mainGoal.trim() ? `هدف اصلی پروژه (اولویت اول — حتماً رعایت شود):\n${mainGoal.trim()}` : '',
      goalsContext ? `اهداف کلیدی پروژه:\n${goalsContext}` : '',
      `فاز: ${phaseTitle}`,
      `مرحله فعلی:\n${JSON.stringify(stage, null, 2)}`,
      skillsCtx.text ? skillsCtx.text : '',
      `ایده‌های شماره‌گذاری‌شده پروژه:\n${numberedIdeasBlock}`,
      `ایده‌های متنی پروژه:\n${ideas}`,
      `زمینه ریپازیتوری:\n${repoCtx.text}`,
    ]
      .filter(Boolean)
      .join('\n\n');

    const messages: ChatMessageInput[] = [
      { role: 'user', content: `زمینه کار:\n${contextHeader}` },
      ...history.map((m) => ({
        role: m.role === 'assistant' ? ('assistant' as const) : ('user' as const),
        content: String(m.content || '').slice(0, 4000),
        attachments: m.attachments,
      })),
    ];

    const raw = await runAIText({
      config,
      systemInstruction,
      messages,
      jsonMode: true,
    });

    const parsed = parseJsonFromAI<{
      reply: string;
      shouldUpdate?: boolean;
      updatedStage?: {
        title: string;
        description: string;
        priority?: string;
        aiTask?: string;
        userTask?: string;
        stackTags?: string[];
        skillsUsed?: string[];
        relatedIdeaIds?: string[];
        relatedIdeaNumbers?: number[];
        acceptanceCriteria?: string[];
        targetFiles: string[];
        prompt: string;
        commitMessage: string;
      } | null;
    }>(raw);

    let updatedStage = parsed.updatedStage || null;
    if (updatedStage) {
      updatedStage = {
        ...updatedStage,
        aiTask: typeof updatedStage.aiTask === 'string' ? updatedStage.aiTask.trim() : undefined,
        userTask: typeof updatedStage.userTask === 'string' ? updatedStage.userTask.trim() : undefined,
        stackTags: Array.isArray(updatedStage.stackTags)
          ? updatedStage.stackTags.map((x) => String(x || '').trim()).filter(Boolean).slice(0, 8)
          : detectedStack.slice(0, 6),
        skillsUsed: Array.isArray(updatedStage.skillsUsed)
          ? updatedStage.skillsUsed.map((x) => String(x || '').trim()).filter(Boolean).slice(0, 8)
          : undefined,
      };
    }
    if (updatedStage && normalizedIdeas.length > 0) {
      const ideaById = new Map(normalizedIdeas.filter((i) => i.id).map((i) => [i.id, i]));
      const ideaByNum = new Map(normalizedIdeas.map((i) => [i.number, i]));
      const linkedNums = new Set<number>();
      const linkedIds = new Set<string>();
      for (const id of Array.isArray(updatedStage.relatedIdeaIds) ? updatedStage.relatedIdeaIds : []) {
        const found = ideaById.get(String(id || '').trim());
        if (found) {
          linkedIds.add(found.id);
          linkedNums.add(found.number);
        }
      }
      for (const n of Array.isArray(updatedStage.relatedIdeaNumbers) ? updatedStage.relatedIdeaNumbers : []) {
        const num = Number(n);
        if (!Number.isInteger(num) || num <= 0) continue;
        const found = ideaByNum.get(num);
        if (found) {
          linkedNums.add(found.number);
          if (found.id) linkedIds.add(found.id);
        }
      }
      updatedStage = {
        ...updatedStage,
        relatedIdeaIds: Array.from(linkedIds),
        relatedIdeaNumbers: Array.from(linkedNums).sort((a, b) => a - b),
      };
    }

    return NextResponse.json({
      reply: parsed.reply || 'پیشنهاد مرحله آماده است.',
      shouldUpdate: Boolean(parsed.shouldUpdate && updatedStage),
      updatedStage,
      referencedFiles: repoCtx.referencedFiles,
    });
  } catch (err) {
    return jsonError(400, err);
  }
}
