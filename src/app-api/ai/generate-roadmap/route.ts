import { NextRequest, NextResponse } from '@/lib/server/nextServerShim';
import { buildRepoContext } from '@/lib/server/gitService';
import { extractAIConfigFromRequest, parseJsonFromAI, runAIText } from '@/lib/server/aiService';
import { headersToRecord, jsonError } from '@/lib/server/http';
import { formatEditorSkillsContext } from '@/lib/editorSkills';
import { detectProjectStack, formatStackRuleForPrompt } from '@/lib/server/stackDetector';
import {
  formatBackendAnalysisContext,
  formatDesignReviewsContext,
  formatFullGoalsContext,
  formatFullReviewContext,
  formatMonetizationContext,
} from '@/lib/server/projectContext';
import {
  formatUserChatRequirements,
  sanitizeGoalRequirements,
} from '@/lib/server/roadmapGoalHelpers';
import type { EditorSkillItem } from '@/types';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  try {

    const config = extractAIConfigFromRequest(headersToRecord(req.headers), body?.aiConfig);
    const projectName = String(body?.projectName || 'پروژه').slice(0, 120);
    const mainGoal = String(body?.mainGoal || '').slice(0, 12000);
    const ideas = String(body?.ideas || '').slice(0, 12000);
    const goals = Array.isArray(body?.goals) ? body.goals.slice(0, 40) : [];
    const ideaItems = Array.isArray(body?.ideaItems) ? body.ideaItems.slice(0, 60) : [];
    const goalChatHistory = Array.isArray(body?.goalChatHistory) ? body.goalChatHistory : [];
    const ideasChatHistory = Array.isArray(body?.ideasChatHistory) ? body.ideasChatHistory : [];
    const editorSkills = Array.isArray(body?.editorSkills)
      ? (body.editorSkills.slice(0, 60) as EditorSkillItem[])
      : [];
    const repoId = typeof body?.repoId === 'string' ? body.repoId : undefined;
    const mode = body?.mode === 'update' ? 'update' : 'create';
    const currentRoadmap = body?.currentRoadmap || null;
    const review = body?.review || null;
    const monetization = body?.monetization || review?.monetization || null;
    const backendAnalysis = body?.backendAnalysis || review?.backendAnalysis || null;
    const designReviews = body?.designReviews || null;

    const goalChatContext = formatUserChatRequirements(
      goalChatHistory,
      'نکات و خواسته‌های مطرح‌شده در گفتگوی مشاور هدف',
      16,
      4500
    );
    const ideasChatContext = formatUserChatRequirements(
      ideasChatHistory,
      'نکات و خواسته‌های مطرح‌شده در گفتگوی ایده‌پردازی',
      14,
      3500
    );

    if (
      !mainGoal.trim() &&
      !ideas.trim() &&
      goals.length === 0 &&
      ideaItems.length === 0 &&
      !goalChatContext &&
      !ideasChatContext &&
      !repoId
    ) {
      return NextResponse.json({ error: 'لطفاً حداقل هدف اصلی سایت، یک ایده یا یک ریپازیتوری کلون‌شده وارد کنید.' }, { status: 400 });
    }

    const skillsCtx = formatEditorSkillsContext(editorSkills);

    const normalizedIdeas: Array<{
      id: string;
      number: number;
      title: string;
      description: string;
      priority: string;
      status: string;
      goalId: string;
      prompt: string;
      targetFiles: string[];
      commitMessage: string;
    }> = ideaItems.map((item: { id?: string; number?: number; title?: string; description?: string; priority?: string; status?: string; goalId?: string; prompt?: string; targetFiles?: string[]; commitMessage?: string }, idx: number) => ({
      id: String(item.id || ''),
      number:
        typeof item.number === 'number' && Number.isInteger(item.number) && item.number > 0
          ? item.number
          : idx + 1,
      title: String(item.title || ''),
      description: String(item.description || ''),
      priority: String(item.priority || 'medium'),
      status: String(item.status || 'idea'),
      goalId: String(item.goalId || '').trim(),
      prompt: String(item.prompt || '').trim(),
      targetFiles: Array.isArray(item.targetFiles) ? item.targetFiles.map((f) => String(f || '').trim()).filter(Boolean).slice(0, 10) : [],
      commitMessage: String(item.commitMessage || '').trim(),
    }));

    const normalizedGoals = goals.map(
      (
        g: { id?: string; title?: string; description?: string; priority?: string; done?: boolean },
        idx: number
      ) => ({
        id: String(g.id || `goal-${idx + 1}`),
        title: String(g.title || '').trim(),
        description: String(g.description || '').trim(),
        priority: String(g.priority || 'high'),
        done: Boolean(g.done),
      })
    ).filter((g: { title: string }) => Boolean(g.title));
    const goalsContext = formatFullGoalsContext(normalizedGoals);
    const goalTitleMap = new Map<string, string>(
      normalizedGoals.map((g: { id: string; title: string }) => [g.id, g.title])
    );
    const isFromScratch = !repoId;

    const structuredIdeasText = normalizedIdeas.length > 0
      ? normalizedIdeas
          .map(
            (item) =>
              [
                `- ایده #${item.number} [id: ${item.id}] [${item.status === 'done' ? 'انجام‌شده' : item.status === 'planned' ? 'در نقشه راه' : 'ایده'}] (${item.priority}) ${item.title}: ${item.description}`,
                item.goalId ? `  متصل به هدف: ${goalTitleMap.get(item.goalId) || item.goalId} [goalId: ${item.goalId}]` : '',
                item.targetFiles.length > 0 ? `  فایل‌های مدنظر: ${item.targetFiles.join(', ')}` : '',
                item.commitMessage ? `  پیام کامیت: ${item.commitMessage}` : '',
                item.prompt ? `  پرامپت تنظیم‌شده کاربر: ${item.prompt.slice(0, 600)}` : '',
              ]
                .filter(Boolean)
                .join('\n')
          )
          .join('\n')
      : '';

    const combinedIdeasText = [
      mainGoal.trim() ? `هدف اصلی:\n${mainGoal.trim()}` : '',
      normalizedGoals.length > 0 ? `اهداف کلیدی:\n${goalsContext}` : '',
      ideas.trim() ? `یادداشت و استراتژی کاربر:\n${ideas.trim()}` : '',
      structuredIdeasText ? `لیست ایده‌های شماره‌گذاری‌شده:\n${structuredIdeasText}` : '',
      goalChatContext,
      ideasChatContext,
    ]
      .filter(Boolean)
      .join('\n\n');

    const repoCtx = await buildRepoContext(repoId, {
      queryText: combinedIdeasText,
      deep: Boolean(repoId),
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
        projectName,
        mainGoal,
        ideas,
        normalizedGoals.map((g: { title: string; description: string }) => `${g.title} ${g.description}`).join(' '),
        normalizedIdeas.map((i) => `${i.title} ${i.description} ${i.prompt}`).join(' '),
        goalChatContext,
        ideasChatContext,
      ].join('\n'),
      repoText: repoCtx.text,
      referencedFiles: repoCtx.referencedFiles,
      backendStack: Array.isArray(backendAnalysis?.stack) ? backendAnalysis.stack : undefined,
    });

    const stackRuleBlock = formatStackRuleForPrompt(detectedStack);
    const activeSkillsList = skillsCtx.activeSkillNames;

    const systemInstruction = `تو یک معمار نرم‌افزار ارشد و طراح محصول سطح بالا (Staff Design Engineer) هستی.
مأموریت مطلق تو: ساخت یا به‌روزرسانی نقشه راهی **دقیقاً منطبق بر هدف اصلی و تمام خواسته‌های واقعی کاربر** به زبان فارسی برای پروژه «${projectName}»${isFromScratch ? ' (ساخت از صفر بدون کد قبلی)' : ' (با بررسی دقیق کد واقعی ریپازیتوری)'}.

${stackRuleBlock}

${activeSkillsList.length > 0 ? `ابزارها و اسکیل‌های فعال متصل‌شده به پروژه: ${activeSkillsList.join('، ')}\n- در مراحل مرتبط با UI/استایل/کامپوننت/بازبینی، نام اسکیل‌های واقعی استفاده‌شده را در \`skillsUsed\` بگذار و دستورالعملشان را در \`prompt\` به کار ببر.` : '- هیچ اسکیل فعالی وصل نشده؛ استانداردهای Anti-AI-Slop، تایپوگرافی دقیق، کنتراست WCAG AA و کامپوننت‌سازی تمیز را در پرامپت‌ها رعایت کن.'}

قانون اول و غیرقابل چشم‌پوشی — وفاداری ۱۰۰٪ به هدف و ریزجزئیات کاربر:
1. **استخراج و پوشش تک‌تک خواسته‌ها (حتی ریزترین جزئیات!):** قبل از نوشتن فازها، تمام جملات \`هدف اصلی\`، \`اهداف کلیدی\`، \`یادداشت و استراتژی\`، \`ایده‌های شماره‌گذاری‌شده\` و \`گفتگوهای هدف/ایده\` را خط‌به‌خط بخوان و **هر قابلیت، صفحه، تعامل، سبک، رنگ، فونت، فاصله، اندازه پیکسلی (مثلاً «فلان دکمه ۱۰ پیکسل بالاتر»، «گوشه ۱۲px»، «عرض ۳۲۰px»)، چیدمان، محدودیت، ابزار و «چه چیزی نمی‌خواهم»** را عیناً با همان عدد/واحد/توصیف دقیق کاربر در \`goalRequirements\` لیست کن و هر کدام را دقیقاً به \`stageIds\` واقعی متصل کن.
2. **حفظ عینی اعداد و جزئیات استایل (Verbatim Spec Preservation):** **اکیداً ممنوع** است جزئیات دقیق کاربر (پیکسل، rem، رنگ hex، زاویه، موقعیت چپ/راست/بالا/پایین، نوع فونت، رفتار هاور یا انیمیشن) را حذف، گرد یا تبدیل به جملات کلی مثل «فاصله مناسب» یا «استایل زیبا» کنی! دقیقاً همان عدد و مشخصه را در \`goalRequirements\`، \`description\`، \`acceptanceCriteria\` و \`prompt\` همان مرحله بنویس.
3. **صفر درصد کلیشه و فاز اضافه:** **اکیداً ممنوع** است که نقشه راه قالب‌تکراری بسازی! اگر هدف کاربر هیچ نیازی به دیتابیس، احراز هویت، درگاه پرداخت، پنل ادمین، سئو یا مانیتایزیشن ندارد (یا کاربر صریحاً «فقط کلاینت‌ساید / بدون بک‌اند» گفته)، **فاز اضافه‌ای برای آن نساز**. تمام فازها را دقیقاً متناسب با خودِ محصول و خواسته‌های کاربر نام‌گذاری و ساختاردهی کن.
4. **اولویت در تعارض:** اگر بین نقدهای قدیمی، درآمدزایی یا مراحل ناتمام قبلی با \`هدف اصلی\` فعلی کاربر تعارضی بود، **همیشه \`هدف اصلی\` و خواسته‌های صریح کاربر** برنده است.
5. **پرامپت‌های اختصاصی و آماده اجرا:** در \`prompt\` هر مرحله، به جای جملات عمومی مثل «یک صفحه مدرن بساز»، دقیقاً اسم بخش‌ها، رفتارها، اعداد پیکسلی/رنگ/فونت گفته‌شده توسط کاربر، جریان کاربر، داده‌ها، حالات خالی/خطا و محدودیت‌های خاص همان کاربر را بنویس.

قوانین طراحی، انیمیشن و رسپانسیو (در خدمت هدف کاربر، نه جایگزین آن):
- **ضد کلیشه هوش مصنوعی (Anti-AI-Slop):** جهت بصری مشخص، تایپوگرافی خوانا، فضای سفید مناسب، پالت کنترل‌شده (60-30-10) و خطوط ظریف (1px hairline)؛ بدون گرادینت بنفش/نئونی جنریک و بدون شلوغی اضافه.
- **انیمیشن‌های لوکس و هدفمند:** فقط جاهایی که تجربه را بهتر می‌کند با \`transform\` و \`opacity\` و رعایت \`prefers-reduced-motion\`.
- **رسپانسیو واقعی بدون حذف قابلیت:** هیچ قابلیتی در موبایل و تبلت نباید خراب یا پنهان شود؛ چیدمان خلوت و کشف‌پذیر با دکمه‌های لمسی ≥44px.
- **تفکیک شفاف \`aiTask\` و \`userTask\`:** برای کاربر غیرمتخصص به زبان ساده بنویس هوش مصنوعی دقیقاً چه کدی می‌سازد (\`aiTask\`) و خودش چه کار دستی/بررسی‌ای انجام می‌دهد (\`userTask\`).
${mode === 'update' ? '\nحالت به‌روزرسانی (update): فقط مراحل دارای \`done: true\` را با همان \`id\` و \`done: true\` حفظ کن. تمام مراحل ناتمام قبلی را اگر با هدف اصلی فعلی هماهنگ نیستند **آزادانه بازنویسی، جایگزین یا حذف کن** و مراحل جدید اضافه کن تا ۱۰۰٪ خواسته‌های فعلی کاربر پوشش داده شوند.' : ''}

قوانین خروجی:
1. خروجی باید فقط یک JSON معتبر باشد (بدون توضیح اضافه بیرون از JSON).
2. ساختار JSON دقیقاً این باشد:
{
  "targetStack": ["React", "TypeScript", "Tailwind CSS"],
  "goalRequirements": [
    {
      "requirement": "یک خواسته مشخص و واقعی استخراج‌شده از متن هدف/اهداف/ایده‌ها/گفتگوی کاربر",
      "stageIds": ["stage-1-1"]
    }
  ],
  "summary": "تحلیل دقیق فارسی: الان کجای کاریم، نقشه راه دقیقاً چطور تک‌تک خواسته‌های هدف کاربر را پوشش می‌دهد و استک انتخابی چیست (۳ تا ۵ جمله)",
  "visionNotes": "جمع‌بندی جهت بصری، محدودیت‌های خواسته‌شده کاربر، اولویت‌بندی فازها و نکات کلیدی فنی/رسپانسیو",
  "phases": [
    {
      "id": "phase-1",
      "title": "فاز ۱: نام دقیق و اختصاصی متناسب با محصول کاربر",
      "description": "هدف دقیق این فاز در راستای هدف اصلی کاربر (۱ تا ۲ جمله)",
      "stages": [
        {
          "id": "stage-1-1",
          "title": "عنوان دقیق و عملیاتی این مرحله",
          "description": "توضیح کامل فارسی (۲ تا ۴ جمله): دقیقاً کدام بخش از هدف کاربر را می‌سازد و بعد از انجام چه تغییری دیده می‌شود.",
          "priority": "critical",
          "aiTask": "هوش مصنوعی در این مرحله دقیقاً چه فایل‌ها و منطقی را می‌سازد/ویرایش می‌کند",
          "userTask": "کاربر به زبان خیلی ساده دقیقاً چه کار دستی یا تستی باید انجام دهد",
          "stackTags": ["React", "Tailwind CSS"],
          "skillsUsed": ["نام اسکیل فعال در صورت استفاده"],
          "relatedGoalIds": ["goal_id_1"],
          "relatedIdeaNumbers": [1],
          "relatedIdeaIds": ["idea_id_1"],
          "acceptanceCriteria": [
            "شرط قابل بررسی مرتبط مستقیم با خواسته کاربر",
            "شرط تست واقعی در موبایل/دسکتاپ یا صحت عملکرد"
          ],
          "targetFiles": ["مسیر واقعی فایل از ریپازیتوری یا مسیر استاندارد مطابق استک واقعی"],
          "prompt": "پرامپت بسیار دقیق، اختصاصی و آماده اجرا شامل:\\n1) خواسته‌ها و جزئیات دقیق هدف کاربر مربوط به همین مرحله\\n2) استک اجباری پروژه (بدون تنزل به HTML/CSS خام در پروژه‌های React/Next.js)\\n3) فایل‌های زیرساختی اجباری در مراحل راه‌اندازی (.gitignore، package.json با نسخه‌های واقعی و scripts صحیح، tsconfig.json، next.config.mjs/vite.config.ts، postcss.config.mjs متناسب با نسخه Tailwind، index.html در Vite، و دایرکتیو 'use client' در کامپوننت‌های تعاملی Next.js)\\n4) اسکیل‌های فعال (در صورت وجود) و استاندارد طراحی Anti-AI-Slop\\n5) فایل‌هایی که باید ساخته یا ویرایش شوند و منطق کامل تعاملات/حالات خطا/حالات خالی\\n6) جزئیات رسپانسیو بدون حذف قابلیت و انیمیشن‌های هدفمند\\n7) نحوه تست و راستی‌آزمایی نهایی (npm install و npm run dev بدون خطا)",
          "commitMessage": "feat: concise english commit message",
          "done": false
        }
      ]
    }
  ]
}
3. مقدار \`priority\` فقط یکی از \`critical\`, \`high\`, \`medium\`, \`low\` باشد.
4. هر خواسته مهم کاربر در \`goalRequirements\` باید حداقل به یک \`stageId\` معتبر در \`phases\` متصل باشد.
5. هر ایده شماره‌گذاری‌شده باید حداقل در یک مرحله پوشش داده شود و \`relatedIdeaNumbers\` و \`relatedIdeaIds\` واقعی آن ثبت شود.
6. تعداد فازها و مراحل را دقیقاً به اندازه نیاز واقعی هدف کاربر تعیین کن (معمولاً ۳ تا ۶ فاز و هر فاز ۲ تا ۴ مرحله باکیفیت و بدون پرکننده اضافه).`;

    const fullReviewCtx = review ? formatFullReviewContext(review).slice(0, 5_000) : '';
    const monetizationCtx = monetization ? formatMonetizationContext(monetization).slice(0, 2_500) : '';
    const backendCtx = backendAnalysis ? formatBackendAnalysisContext(backendAnalysis).slice(0, 2_500) : '';
    const designCtx = designReviews ? formatDesignReviewsContext(designReviews).slice(0, 2_500) : '';

    const userPrompt = [
      `حالت درخواست: ${mode === 'update' ? 'به‌روزرسانی نقشه راه بر اساس هدف فعلی کاربر (مراحل done: true حفظ و مراحل ناتمام متناسب با هدف جدید بازنویسی شوند)' : isFromScratch ? 'ساخت نقشه راه کامل از صفر تا صد دقیقاً بر اساس هدف و خواسته‌های کاربر' : 'ساخت نقشه راه جدید دقیقاً بر اساس هدف و خواسته‌های کاربر'}`,
      `### اولویت شماره ۱ — هدف اصلی و خواسته‌های قطعی کاربر (مرجع اصلی کل نقشه راه):\n${mainGoal.trim() ? mainGoal.trim() : '(هدف اصلی جداگانه نوشته نشده؛ از اهداف، ایده‌ها و گفتگوها استفاده کن)'}`,
      normalizedGoals.length > 0 ? `### اهداف کلیدی ساختاریافته:\n${goalsContext}` : '',
      ideas.trim() ? `### یادداشت و استراتژی کلی کاربر:\n${ideas.trim()}` : '',
      structuredIdeasText ? `### لیست ایده‌های شماره‌گذاری‌شده کاربر:\n${structuredIdeasText}` : '',
      goalChatContext ? `### ${goalChatContext}` : '',
      ideasChatContext ? `### ${ideasChatContext}` : '',
      detectedStack.length > 0 ? `استک تشخیص‌داده‌شده: ${detectedStack.join(', ')}` : '',
      skillsCtx.text ? skillsCtx.text : '',
      isFromScratch
        ? 'وضعیت کد: هنوز هیچ ریپازیتوری گیت‌هابی وجود ندارد — پروژه از صفر ساخته می‌شود.'
        : `کد واقعی ریپازیتوری روی دیسک:\n${repoCtx.text}`,
      fullReviewCtx ? `زمینه کمکی — نقدها و ایرادات فعلی (فقط اگر با هدف اصلی هم‌راستا هستند لحاظ شوند):\n${fullReviewCtx}` : '',
      backendCtx ? `زمینه کمکی — وضعیت بک‌اند و API:\n${backendCtx}` : '',
      designCtx ? `زمینه کمکی — نقدهای طراحی و استایل:\n${designCtx}` : '',
      monetizationCtx ? `زمینه کمکی — درآمدزایی (فقط در صورت ارتباط با هدف کاربر):\n${monetizationCtx}` : '',
      currentRoadmap && mode === 'update'
        ? `نقشه راه قبلی (فقط مراحل done: true حفظ شوند؛ بقیه را مطابق هدف فعلی بازنویسی کن):\n${JSON.stringify(currentRoadmap).slice(0, 12000)}`
        : '',
    ]
      .filter(Boolean)
      .join('\n\n==================\n\n');

    const raw = await runAIText({
      config,
      systemInstruction,
      messages: [{ role: 'user', content: userPrompt }],
      jsonMode: true,
      allowCouncil: true,
    });

    const parsed = parseJsonFromAI<{
      targetStack?: string[];
      goalRequirements?: Array<{ requirement?: string; stageIds?: string[] }>;
      summary?: string;
      visionNotes?: string;
      phases?: Array<{
        id?: string;
        title?: string;
        description?: string;
        stages?: Array<Record<string, unknown>>;
      }>;
    }>(raw);

    if (!parsed || !Array.isArray(parsed.phases) || parsed.phases.length === 0) {
      throw new Error('نقشه راه تولیدشده کامل نبود. لطفاً دوباره امتحان کنید.');
    }

    const ideaById = new Map(normalizedIdeas.filter((i) => i.id).map((i) => [i.id, i]));
    const ideaByNum = new Map(normalizedIdeas.map((i) => [i.number, i]));

    const normalizeStageLinks = (stage: Record<string, unknown>) => {
      const rawIds = Array.isArray(stage.relatedIdeaIds) ? stage.relatedIdeaIds : [];
      const rawNums = Array.isArray(stage.relatedIdeaNumbers) ? stage.relatedIdeaNumbers : [];
      const linkedNums = new Set<number>();
      const linkedIds = new Set<string>();
      for (const id of rawIds) {
        const key = String(id || '').trim();
        const found = ideaById.get(key);
        if (found) {
          linkedIds.add(found.id);
          linkedNums.add(found.number);
        }
      }
      for (const n of rawNums) {
        const num = Number(n);
        if (!Number.isInteger(num) || num <= 0) continue;
        const found = ideaByNum.get(num);
        if (found) {
          linkedNums.add(found.number);
          if (found.id) linkedIds.add(found.id);
        }
      }
      return {
        relatedIdeaIds: Array.from(linkedIds),
        relatedIdeaNumbers: Array.from(linkedNums).sort((a, b) => a - b),
      };
    };

    const allowedPriorities = new Set(['critical', 'high', 'medium', 'low']);
    const previouslyDoneIds = new Set<string>();
    if (
      mode === 'update' &&
      currentRoadmap &&
      typeof currentRoadmap === 'object' &&
      Array.isArray((currentRoadmap as { phases?: unknown }).phases)
    ) {
      for (const p of (currentRoadmap as { phases: Array<{ stages?: unknown }> }).phases) {
        if (!p || !Array.isArray(p.stages)) continue;
        for (const s of p.stages) {
          if (
            s &&
            typeof s === 'object' &&
            (s as { done?: unknown }).done === true &&
            typeof (s as { id?: unknown }).id === 'string'
          ) {
            previouslyDoneIds.add(String((s as { id: string }).id).trim());
          }
        }
      }
    }

    const usedPhaseIds = new Set<string>();
    const usedStageIds = new Set<string>();

    const makeUniqueId = (rawId: unknown, fallback: string, used: Set<string>) => {
      const base =
        typeof rawId === 'string' && rawId.trim()
          ? rawId.trim().slice(0, 80)
          : fallback;
      let candidate = base;
      let suffix = 2;
      while (used.has(candidate)) {
        candidate = `${base}-${suffix}`;
        suffix += 1;
      }
      used.add(candidate);
      return candidate;
    };

    const sanitizeStringArray = (val: unknown, limit = 12): string[] => {
      if (!Array.isArray(val)) return [];
      return val
        .map((item) => String(item ?? '').trim())
        .filter(Boolean)
        .slice(0, limit);
    };

    const parsedStack = sanitizeStringArray(parsed.targetStack, 10);
    const finalTargetStack = Array.from(new Set([...detectedStack, ...parsedStack])).slice(0, 10);
    const activeSkillsSet = new Set(activeSkillsList);

    const phases = parsed.phases.map((phase, phaseIdx) => {
      const phaseId = makeUniqueId(phase?.id, `phase-${phaseIdx + 1}`, usedPhaseIds);
      const rawStages = Array.isArray(phase?.stages) ? phase.stages : [];
      return {
        id: phaseId,
        title:
          typeof phase?.title === 'string' && phase.title.trim()
            ? phase.title.trim()
            : `فاز ${phaseIdx + 1}`,
        description: typeof phase?.description === 'string' ? phase.description.trim() : '',
        stages: rawStages.map((st, stageIdx) => {
          const stageId = makeUniqueId(
            st?.id,
            `stage-${phaseIdx + 1}-${stageIdx + 1}`,
            usedStageIds
          );
          const rawPriority = String(st?.priority || 'medium').toLowerCase();
          const priority = allowedPriorities.has(rawPriority) ? rawPriority : 'medium';
          const rawTitle = typeof st?.title === 'string' ? st.title.trim() : '';
          const validGoalIds = new Set(normalizedGoals.map((g: { id: string }) => g.id));
          const relatedGoalIds = sanitizeStringArray(st?.relatedGoalIds, 10).filter((id) =>
            validGoalIds.has(id)
          );
          const skillsUsed = sanitizeStringArray(st?.skillsUsed, 8).filter(
            (s) => activeSkillsSet.size === 0 || activeSkillsSet.has(s)
          );
          const stackTags = sanitizeStringArray(st?.stackTags, 8);
          return {
            id: stageId,
            title: rawTitle || `مرحله ${stageIdx + 1}`,
            description: typeof st?.description === 'string' ? st.description.trim() : '',
            priority,
            aiTask: typeof st?.aiTask === 'string' ? st.aiTask.trim() : undefined,
            userTask: typeof st?.userTask === 'string' ? st.userTask.trim() : undefined,
            stackTags: stackTags.length > 0 ? stackTags : finalTargetStack.slice(0, 4),
            skillsUsed,
            acceptanceCriteria: sanitizeStringArray(st?.acceptanceCriteria, 10),
            targetFiles: sanitizeStringArray(st?.targetFiles, 20),
            prompt: typeof st?.prompt === 'string' ? st.prompt.trim() : '',
            commitMessage:
              typeof st?.commitMessage === 'string' && st.commitMessage.trim()
                ? st.commitMessage.trim().slice(0, 160)
                : `feat: implement ${stageId}`,
            done: Boolean(st?.done === true || previouslyDoneIds.has(stageId)),
            relatedGoalIds,
            ...normalizeStageLinks(st || {}),
          };
        }),
      };
    });

    const goalRequirements = sanitizeGoalRequirements(parsed.goalRequirements, usedStageIds);

    const sanitizedRoadmap = {
      summary: typeof parsed.summary === 'string' ? parsed.summary.trim() : '',
      visionNotes: typeof parsed.visionNotes === 'string' ? parsed.visionNotes.trim() : '',
      targetStack: finalTargetStack,
      activeSkills: activeSkillsList,
      goalRequirements,
      updatedAt: new Date().toISOString(),
      phases,
    };

    return NextResponse.json({
      roadmap: sanitizedRoadmap,
      referencedFiles: repoCtx.referencedFiles,
    });
  } catch (err) {
    return jsonError(400, err);
  }
}
