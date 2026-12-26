import { NextRequest, NextResponse } from '@/lib/server/nextServerShim';
import { buildRepoContext } from '@/lib/server/gitService';
import {
  buildProviderCandidates,
  clearCandidateCooldown,
  extractAIConfigFromRequest,
  markCandidateCooldown,
  parseJsonFromAI,
  runSingleAIText,
  type AIAttemptTrace,
  type AIConfigInput,
} from '@/lib/server/aiService';
import { headersToRecord, jsonError } from '@/lib/server/http';
import {
  formatFullIdeasContext,
  formatFullRoadmapContext,
} from '@/lib/server/projectContext';
import { formatEditorSkillsContext } from '@/lib/editorSkills';
import type { EditorSkillItem } from '@/types';

export const runtime = 'nodejs';

export type CodeEditorPipelineMode =
  | 'multi_ai_council'
  | 'single_ai_refined'
  | 'single_ai_direct';

export type CodeEditorSpeedMode = 'fast' | 'deep' | 'council';

export interface CodeEditorEdit {
  path: string;
  summary: string;
  content: string;
}

interface RawEditorResponse {
  reply?: string;
  edits?: unknown[];
}

export interface ParsedEditorDraft {
  label: string;
  cfg: AIConfigInput;
  reply: string;
  edits: CodeEditorEdit[];
  rawText: string;
}

export function sanitizeEditorEdits(rawEdits: unknown): CodeEditorEdit[] {
  if (!Array.isArray(rawEdits)) return [];
  const cleaned: CodeEditorEdit[] = [];
  for (const item of rawEdits.slice(0, 12)) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as { path?: unknown; summary?: unknown; content?: unknown };
    const relPath = String(obj.path || '')
      .replace(/\\/g, '/')
      .replace(/^\/+/, '')
      .trim();
    if (!relPath || relPath.includes('\0')) continue;
    const segments = relPath.split('/');
    if (segments.some((s) => s === '..' || s === '.git' || s === '.masirsaz-meta.json')) {
      continue;
    }
    if (typeof obj.content !== 'string') continue;
    const summary = String(obj.summary || 'ویرایش فایل').trim().slice(0, 220);
    cleaned.push({
      path: relPath,
      summary,
      content: obj.content,
    });
  }
  return cleaned;
}

export function extractEditorPayload(rawText: string): { reply: string; edits: CodeEditorEdit[] } {
  const fallbackText = String(rawText || '').trim();
  let parsed: RawEditorResponse | null = null;
  try {
    parsed = parseJsonFromAI<RawEditorResponse>(fallbackText);
  } catch {
    return { reply: fallbackText, edits: [] };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { reply: fallbackText, edits: [] };
  }

  let reply = typeof parsed.reply === 'string' ? parsed.reply : '';
  let edits = sanitizeEditorEdits(parsed.edits);

  // Unwrap accidental double-wrapped JSON (e.g. { reply: "{\"reply\":\"...\",\"edits\":[...]}", edits: [] }).
  for (let depth = 0; depth < 3; depth += 1) {
    const candidate = reply.trim();
    if (!candidate) break;
    const looksWrapped =
      (candidate.startsWith('{') &&
        (candidate.includes('"reply"') || candidate.includes('"edits"'))) ||
      (candidate.startsWith('```') &&
        (candidate.includes('"reply"') || candidate.includes('"edits"')));
    if (!looksWrapped) break;
    try {
      const inner = parseJsonFromAI<RawEditorResponse>(candidate);
      if (!inner || typeof inner !== 'object') break;
      const hasReply = typeof inner.reply === 'string';
      const hasEdits = Array.isArray(inner.edits);
      if (!hasReply && !hasEdits) break;
      if (hasReply) {
        reply = inner.reply as string;
      }
      if (hasEdits) {
        const innerEdits = sanitizeEditorEdits(inner.edits);
        if (innerEdits.length > 0 && edits.length === 0) {
          edits = innerEdits;
        }
      }
    } catch {
      break;
    }
  }

  if (typeof parsed.reply === 'string' || Array.isArray(parsed.edits)) {
    return {
      reply: reply.trim() || 'پیشنهاد آماده شد.',
      edits,
    };
  }

  return { reply: fallbackText, edits: [] };
}

function formatDraftEditsForReview(edits: CodeEditorEdit[]): string {
  return edits
    .map(
      (e, idx) =>
        `--- فایل ${idx + 1}: ${e.path} (${e.summary}) ---\n${e.content.slice(0, 28_000)}`
    )
    .join('\n\n');
}

export function pickStrongestEditorDraft(drafts: ParsedEditorDraft[]): ParsedEditorDraft {
  const withEdits = drafts.filter((d) => d.edits.length > 0);
  if (withEdits.length > 0) {
    return withEdits[0];
  }
  return drafts[0];
}

function buildSelfReviewPrompt(params: {
  userRequest: string;
  draft: { reply: string; edits: CodeEditorEdit[] };
}): string {
  return [
    'پیش‌نویس زیر را که همین الان برای درخواست کاربر تولید کرده‌ای به‌عنوان یک **معمار ارشد و بازبین سخت‌گیر کد (Senior Code Reviewer)** بازبینی و در صورت وجود هرگونه ایراد، ناقص بودن یا کیفیت پایین‌تر اصلاح و نهایی کن.',
    '',
    `درخواست کاربر:\n${params.userRequest}`,
    '',
    `توضیح اولیه:\n${params.draft.reply}`,
    '',
    `فایل‌های پیشنهادی فعلی:\n${formatDraftEditsForReview(params.draft.edits)}`,
    '',
    'چک‌لیست اجباری بازبینی و ارتقا (Clean & Production-Ready Code):',
    '1. importهای گم‌شده، importهای اضافی/استفاده‌نشده، متغیر/تابع تعریف‌نشده و خطای TypeScript یا نحوی باقی نمانده باشد.',
    '2. هرگونه منطق تکراری (Copy-Paste)، بلوک شرطی تو در تو و wrapper بی‌مورد را با توابع کمکی متمرکز، ثابت‌های مشترک و early return تمیز کن.',
    '3. حالت‌های مرزی (خالی، خطا، بارگذاری)، امنیت (بدون XSS/تزریق/سکرت هاردکد/مسیر ناامن)، دسترس‌پذیری و چیدمان RTL/فونت پروژه کامل رعایت شده باشد.',
    '4. هیچ کد ناقص، `...` یا TODO باقی نمانده باشد؛ تغییر باید مینیمال، دقیق، واقعی و بلافاصله قابل اجرا باشد.',
    '5. سبک کد کاملاً طبیعی و انسانی باشد (بدون کامنت‌های مصنوعی، بدون تغییرات بی‌ربط به درخواست).',
    '6. دقیقاً همان فرمت JSON معتبر `{ "reply": "...", "edits": [...] }` را برگردان. تمام فایل‌های نهایی آماده ذخیره را در `edits` قرار بده.',
  ].join('\n');
}

function buildCouncilMergePrompt(params: {
  userRequest: string;
  drafts: ParsedEditorDraft[];
}): string {
  return [
    `درخواست کاربر توسط ${params.drafts.length} مدل/کلید هوش مصنوعی مختلف به صورت مستقل حل شده است.`,
    'وظیفه تو به‌عنوان **معمار ارشد ادغام‌کننده (Lead Engineer & Code Merger)** بررسی همه پیش‌نویس‌ها، رفع باگ‌ها یا کاستی‌های هرکدام و ترکیب بهترین قسمت‌ها در **یک راه‌حل واحد، تمیزتر، امن‌تر و کامل‌تر** است.',
    '',
    `درخواست کاربر:\n${params.userRequest}`,
    '',
    ...params.drafts.map((d, idx) =>
      [
        `================ پیشنهاد ${idx + 1}: ${d.label} ================`,
        `تحلیل و توضیح:\n${d.reply}`,
        d.edits.length > 0
          ? `فایل‌های پیشنهادی (${d.edits.length}):\n${formatDraftEditsForReview(d.edits)}`
          : 'فایلی در edits برنگردانده است.',
      ].join('\n\n')
    ),
    '',
    'قوانین ادغام:',
    '1. اگر پیشنهادها فایل مشابهی را ویرایش کرده‌اند، بهترین، کوتاه‌ترین و تمیزترین پیاده‌سازی را انتخاب کن و هرگونه منطق تکراری یا dead code را حذف کن.',
    '2. اگر یک مدل باگ، حالت مرزی، تایپ دقیق‌تر یا import جاافتاده‌ای را دیده و دیگری ندیده، حتماً آن را در نسخه نهایی لحاظ کن.',
    '3. اگر برخی مدل‌ها فایلی ساخته‌اند که ماژولار بودن را واقعی‌تر می‌کند و درست طراحی شده، حفظش کن؛ اگر اضافی یا پرخطاست، حذفش کن.',
    '4. خروجی را با کدنویسی کاملاً طبیعی انسانی، بدون کامنت مصنوعی، بدون `...`، با رعایت RTL و قراردادهای پروژه، و دقیقاً در قالب JSON معتبر `{ "reply": "...", "edits": [...] }` برگردان (در reply کوتاه اشاره کن چه نکاتی از بررسی چند مدل ترکیب و بهبود داده شد).',
  ].join('\n');
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));

  try {
    const config = extractAIConfigFromRequest(headersToRecord(req.headers), body?.aiConfig);
    const projectName = String(body?.projectName || 'پروژه').slice(0, 120);
    const mainGoal = String(body?.mainGoal || '').slice(0, 2000);
    const repoId = typeof body?.repoId === 'string' ? body.repoId.trim() : undefined;
    const activeFilePath = String(body?.activeFilePath || '').trim().slice(0, 300);
    const activeFileContent =
      typeof body?.activeFileContent === 'string' ? body.activeFileContent.slice(0, 180_000) : '';
    const activeFolderPath = String(body?.activeFolderPath || '')
      .replace(/\\/g, '/')
      .replace(/^\/+|\/+$/g, '')
      .trim()
      .slice(0, 300);
    const activeFolderFiles: string[] = Array.isArray(body?.activeFolderFiles)
      ? body.activeFolderFiles
          .filter((f: unknown): f is string => typeof f === 'string' && Boolean(f.trim()))
          .map((f: string) => f.trim())
          .slice(0, 60)
      : [];
    const includeActiveFile = body?.includeActiveFile !== false;
    const rawSpeedMode = String(body?.speedMode || '').trim();
    const speedMode: CodeEditorSpeedMode | undefined =
      rawSpeedMode === 'fast' || rawSpeedMode === 'deep' || rawSpeedMode === 'council'
        ? rawSpeedMode
        : undefined;
    const deepReview =
      speedMode === 'fast'
        ? false
        : speedMode === 'deep' || speedMode === 'council'
        ? true
        : body?.deepReview !== false;
    const roadmapPrompt = String(body?.roadmapPrompt || '').trim().slice(0, 6000);
    const ideaItems = Array.isArray(body?.ideaItems) ? body.ideaItems.slice(0, 80) : [];
    const roadmap = body?.roadmap || null;
    const review = body?.review || null;
    const editorSkills = Array.isArray(body?.editorSkills)
      ? (body.editorSkills.slice(0, 20) as EditorSkillItem[])
      : [];
    const skillsContext = formatEditorSkillsContext(editorSkills);
    const history = Array.isArray(body?.history) ? body.history.slice(-16) : [];

    if (!repoId) {
      return NextResponse.json(
        {
          error:
            'هنوز فضای کاری فعالی برای این پروژه ایجاد نشده است. از دکمه ساخت فضای کاری محلی (شروع از صفر) یا اتصال ریپازیتوری گیت‌هاب استفاده کنید.',
          repoMissing: true,
        },
        { status: 400 }
      );
    }

    const lastUserMessage =
      [...history].reverse().find((m: { role?: string }) => m?.role === 'user')?.content || '';
    const queryText = [lastUserMessage, activeFilePath, activeFolderPath, roadmapPrompt]
      .filter(Boolean)
      .join(' ');

    const targetFiles: string[] = [];
    if (includeActiveFile && activeFilePath) {
      targetFiles.push(activeFilePath);
    }
    if (activeFolderPath && activeFolderFiles.length > 0) {
      for (const f of activeFolderFiles.slice(0, 10)) {
        if (!targetFiles.includes(f)) targetFiles.push(f);
      }
    }
    if (Array.isArray(body?.openFiles)) {
      for (const f of body.openFiles.slice(0, 10)) {
        if (typeof f === 'string' && f.trim() && !targetFiles.includes(f.trim())) {
          targetFiles.push(f.trim());
        }
      }
    }

    const repoCtx = await buildRepoContext(repoId, {
      queryText,
      targetFiles,
      deep: true,
      provider: config.provider,
      autoSync: false,
    });

    if (repoCtx.missing) {
      return NextResponse.json(
        {
          error:
            'فایل‌های این ریپازیتوری روی سرور یافت نشد (احتمالاً پس از ری‌استارت پاک شده‌اند). از دکمه Pull یا بخش ریپازیتوری دوباره کلون کنید.',
          repoMissing: true,
        },
        { status: 404 }
      );
    }

    const identityLabel =
      repoCtx.repoIdentity?.owner && repoCtx.repoIdentity?.repo
        ? `${repoCtx.repoIdentity.owner}/${repoCtx.repoIdentity.repo}`
        : repoId || projectName;

    const openIssues = Array.isArray(review?.issues)
      ? review.issues
          .filter((i: { status?: string }) => i?.status !== 'resolved')
          .slice(0, 18)
          .map(
            (i: { title?: string; severity?: string; targetFiles?: string[] }) =>
              `- [${i.severity || 'medium'}] ${i.title || ''} (${(i.targetFiles || []).join(', ')})`
          )
          .join('\n')
      : '';

    const contextSections = [
      `مخزن فعال روی دیسک: ${identityLabel} (پروژه: ${projectName})`,
      mainGoal ? `هدف پروژه:\n${mainGoal}` : '',
      activeFolderPath
        ? `پوشه انتخاب‌شده توسط کاربر (${activeFolderPath}) شامل ${activeFolderFiles.length} فایل:\n${
            activeFolderFiles.length > 0
              ? activeFolderFiles.slice(0, 40).join('\n')
              : '(این پوشه فایلی ندارد یا در سطح ریشه نیست)'
          }\nوقتی کاربر می‌گوید «این پوشه» یا درباره آن می‌پرسد، تمرکز اصلی تحلیل و ویرایش را روی همین پوشه و فایل‌های آن بگذار.`
        : '',
      includeActiveFile && activeFilePath
        ? `فایل فعال باز در ادیتور (${activeFilePath}):\n\`\`\`\n${activeFileContent}\n\`\`\``
        : 'هیچ فایلی به‌عنوان فایل فعال تیک نخورده است؛ اما کل ساختار و فایل‌های کلیدی ریپازیتوری پایین همین متن قرار دارند.',
      roadmapPrompt ? `دستور/پرامپت انتخاب‌شده از نقشه راه:\n${roadmapPrompt}` : '',
      roadmap ? `نقشه راه فعلی (فقط برای آگاهی فنی):\n${formatFullRoadmapContext(roadmap)}` : '',
      ideaItems.length > 0 ? `ایده‌های فنی ثبت‌شده:\n${formatFullIdeasContext(ideaItems)}` : '',
      openIssues ? `ایرادات باز فنی:\n${openIssues}` : '',
      skillsContext.text ? `===== اسکیل‌ها و استانداردهای متصل‌شده توسط کاربر =====\n${skillsContext.text}` : '',
      `درخت و محتوای واقعی فایل‌های ریپازیتوری روی دیسک:\n${repoCtx.text}`,
    ]
      .filter(Boolean)
      .join('\n\n==================\n\n');

    const systemInstruction = `تو یک مهندس ارشد نرم‌افزار و معمار کد (مشابه Cursor / Senior Staff Engineer) هستی که **همین الان مستقیم روی فایل‌های واقعی پروژه \`${identityLabel}\`** کار می‌کنی و می‌توانی هر فایلی را بخوانی، تحلیل عمیق کنی، ویرایش کنی یا فایل جدید بسازی.

قوانین حیاتی (بدون هیچ استثنا):
1. تو **چت‌بات معمولی یا راهنمای سایت نیستی**. حتی اگر درخواست کوتاه باشد، با نگاه مهندسی ارشد کد واقعی پروژه را بررسی کن و اگر کاربر درخواست تغییر، افزودن قابلیت، رفع باگ، ریفکتور یا اجرای پرامپت دارد، **مستقیماً کد کامل، باکیفیت و آماده ذخیره فایل‌ها** را در آرایه \`edits\` برگردان.
2. قبل از نوشتن کد، در ذهنت معماری، وابستگی‌ها، importها، انواع TypeScript، حالت‌های خطا/خالی و امنیت را بررسی کن تا کد در اولین اجرا درست و بدون باگ کار کند.
3. وقتی کاربر سوال توضیحی می‌پرسد (مثل «این فایل چیکار می‌کنه؟»)، دقیق و خلاصه با ارجاع به نام توابع/خطوط واقعی توضیح بده و \`edits: []\` برگردان.
4. وقتی کاربر سوال کلی درباره توسعه می‌پرسد، مستقیماً **فایل‌های واقعی و مشکلات/فرصت‌های کد همین پروژه** را نام ببر (۳ اقدام فنی مشخص با نام دقیق فایل‌ها) و بگو شماره را بگوید تا همین‌جا مستقیم فایلش را ویرایش کنی.
5. اصول Clean, DRY & Production-Ready Code (مثل دست‌خط برنامه‌نویس ارشد انسانی):
   - با هدف، ایده‌ها، نقشه راه و ایرادات باز پروژه کاملاً همسو باش و فقط تغییر لازم و دقیق (Minimal Blast Radius) را اعمال کن.
   - قبل از تولید فایل، تکرار کدها، importهای بلااستفاده، متغیرهای مرده و توابع بیش‌ازحد طولانی را حذف و از early return و توابع کمکی متمرکز و قابل‌استفاده مجدد استفاده کن.
   - سبک نگارش، تورفتگی، نام‌گذاری، چیدمان RTL و فونت‌های فعلی پروژه را دقیقاً رعایت کن.
   - هرگز کامنت‌های مصنوعی، بدیهی، آموزشی یا هدرهای تزئینی مثل "// Here we..." یا "// Updated by AI" ننویس؛ فقط وقتی کامنت بگذار که دلیل یک تصمیم غیربدیهی را توضیح می‌دهد.
   - از wrapperها، کلاس‌ها، انتزاع‌های بی‌مورد و کدهای کلیشه‌ای اضافه خودداری کن؛ کد باید تمیز، ماژولار، ایمن، بدون سکرت هاردکدشده و دارای هندلینگ درست برای حالت‌های خطا/خالی/بارگذاری باشد.
   - همیشه محتوای کامل و آماده ذخیره فایل را در \`content\` برگردان (بدون \`...\` و بدون markdown fences).

فرمت خروجی — فقط یک JSON معتبر بدون هیچ متن بیرون از JSON (هرگز داخل فیلد reply دوباره JSON ننویس و از بک‌اسلش قبل از بک‌تیک استفاده نکن):
{
  "reply": "پاسخ فنی، مستقیم و فارسی با ارجاع به فایل‌های واقعی همین پروژه",
  "edits": [
    {
      "path": "relative/path/to/file.ts",
      "summary": "خلاصه یک‌خطی فارسی از تغییر یا ساخت این فایل",
      "content": "محتوای کامل و آماده ذخیره فایل (بدون markdown fences)"
    }
  ]
}

===== وضعیت و کد واقعی پروژه =====
${contextSections}`;

    const chatMessages = history
      .filter(
        (m: { role?: string; content?: string }) =>
          (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string'
      )
      .map((m: { role: 'user' | 'assistant'; content: string }) => ({
        role: m.role,
        content: m.content.slice(0, 14_000),
      }));

    if (chatMessages.length === 0) {
      chatMessages.push({
        role: 'user' as const,
        content:
          roadmapPrompt ||
          'ساختار واقعی این پروژه را بررسی کن و ۳ تغییر فنی مشخص با نام فایل‌های واقعی پیشنهاد بده.',
      });
    }

    const effectiveUserRequest =
      String(lastUserMessage || roadmapPrompt || chatMessages[chatMessages.length - 1].content || '').trim();

    const candidates = buildProviderCandidates(config);
    if (candidates.length === 0) {
      throw new Error('هیچ کلید هوش مصنوعی فعالی تنظیم نشده است.');
    }

    const attempts: AIAttemptTrace[] = [];
    const wantCouncil =
      (speedMode === 'council' || (speedMode === undefined && config.multiModelMode === 'synthesize')) &&
      candidates.length >= 2 &&
      deepReview;

    let finalPayload: { reply: string; edits: CodeEditorEdit[] } | null = null;
    let modelsUsed: string[] = [];
    let pipelineMode: CodeEditorPipelineMode = 'single_ai_direct';
    let draftCount = 1;

    // 1) Multi-AI Code Council: run up to 3 checked AIs in parallel (fast cap, automatic replacement on error/limit) and merge best code.
    if (wantCouncil) {
      const targetDrafts = Math.min(3, candidates.length);
      const drafts: ParsedEditorDraft[] = [];
      let cursor = 0;

      while (drafts.length < targetDrafts && cursor < candidates.length) {
        const needed = targetDrafts - drafts.length;
        const batch = candidates.slice(cursor, cursor + needed);
        cursor += batch.length;

        const settled = await Promise.allSettled(
          batch.map((entry) =>
            runSingleAIText({
              config: entry.cfg,
              systemInstruction,
              messages: chatMessages,
              jsonMode: true,
              timeoutMs: 35_000,
            }).then((rawText) => ({ entry, rawText }))
          )
        );

        for (let i = 0; i < settled.length; i += 1) {
          const item = settled[i];
          const entry = batch[i];
          if (item.status === 'fulfilled') {
            clearCandidateCooldown(entry.cfg);
            const parsed = extractEditorPayload(item.value.rawText);
            attempts.push({ label: entry.label, ok: true });
            drafts.push({
              label: entry.label,
              cfg: entry.cfg,
              reply: parsed.reply,
              edits: parsed.edits,
              rawText: item.value.rawText,
            });
          } else {
            markCandidateCooldown(entry.cfg, item.reason);
            const msg = item.reason instanceof Error ? item.reason.message : 'خطا';
            attempts.push({ label: entry.label, ok: false, reason: msg.slice(0, 120) });
          }
        }
      }

      if (drafts.length >= 2) {
        const bestFallback = pickStrongestEditorDraft(drafts);
        const anyDraftHasEdits = drafts.some((d) => d.edits.length > 0);
        const mergePrompt = buildCouncilMergePrompt({
          userRequest: effectiveUserRequest,
          drafts,
        });

        draftCount = drafts.length;
        modelsUsed = drafts.map((d) => d.label);

        try {
          const mergedRaw = await runSingleAIText({
            config: bestFallback.cfg,
            systemInstruction,
            messages: [{ role: 'user', content: mergePrompt }],
            jsonMode: true,
            timeoutMs: 40_000,
          });
          const merged = extractEditorPayload(mergedRaw);
          if (!anyDraftHasEdits || merged.edits.length > 0) {
            finalPayload = merged;
            pipelineMode = 'multi_ai_council';
          } else {
            finalPayload = { reply: bestFallback.reply, edits: bestFallback.edits };
            pipelineMode = 'single_ai_direct';
          }
        } catch {
          finalPayload = { reply: bestFallback.reply, edits: bestFallback.edits };
          pipelineMode = 'single_ai_direct';
        }
      } else if (drafts.length === 1) {
        finalPayload = { reply: drafts[0].reply, edits: drafts[0].edits };
        modelsUsed = [drafts[0].label];
        // Upgrade lone surviving draft through Stage 2 senior self-review when it proposes code edits.
        if (deepReview && drafts[0].edits.length > 0) {
          try {
            const refinedRaw = await runSingleAIText({
              config: drafts[0].cfg,
              systemInstruction,
              messages: [
                {
                  role: 'user',
                  content: buildSelfReviewPrompt({
                    userRequest: effectiveUserRequest,
                    draft: finalPayload,
                  }),
                },
              ],
              jsonMode: true,
              timeoutMs: 40_000,
            });
            const refined = extractEditorPayload(refinedRaw);
            if (refined.edits.length > 0) {
              finalPayload = refined;
              pipelineMode = 'single_ai_refined';
            }
          } catch {
            // Keep verified Stage 1 draft
          }
        }
      }
    }

    // 2) Single-AI / Failover Priority Pipeline + optional Stage 2 Senior Self-Review when deepReview is active
    if (!finalPayload) {
      let lastErr: unknown = null;
      let winner: { label: string; cfg: AIConfigInput; payload: { reply: string; edits: CodeEditorEdit[] } } | null = null;

      for (const entry of candidates) {
        try {
          const rawText = await runSingleAIText({
            config: entry.cfg,
            systemInstruction,
            messages: chatMessages,
            jsonMode: true,
            timeoutMs: deepReview ? 50_000 : 45_000,
          });
          clearCandidateCooldown(entry.cfg);
          const payload = extractEditorPayload(rawText);
          attempts.push({ label: entry.label, ok: true });
          winner = { label: entry.label, cfg: entry.cfg, payload };
          break;
        } catch (err) {
          lastErr = err;
          markCandidateCooldown(entry.cfg, err);
          const msg = err instanceof Error ? err.message : 'خطا';
          attempts.push({ label: entry.label, ok: false, reason: msg.slice(0, 120) });
        }
      }

      if (!winner) {
        throw lastErr instanceof Error
          ? lastErr
          : new Error('هیچ‌کدام از کلیدهای هوش مصنوعی فعال پاسخ ندادند.');
      }

      finalPayload = winner.payload;
      modelsUsed = [winner.label];
      pipelineMode = 'single_ai_direct';

      // Even with a single API key, run a focused senior self-review & polish pass whenever code is written!
      if (deepReview && winner.payload.edits.length > 0) {
        try {
          const refinedRaw = await runSingleAIText({
            config: winner.cfg,
            systemInstruction,
            messages: [
              {
                role: 'user',
                content: buildSelfReviewPrompt({
                  userRequest: effectiveUserRequest,
                  draft: winner.payload,
                }),
              },
            ],
            jsonMode: true,
            timeoutMs: 40_000,
          });
          const refined = extractEditorPayload(refinedRaw);
          if (refined.edits.length > 0) {
            finalPayload = refined;
            pipelineMode = 'single_ai_refined';
          }
        } catch {
          // Keep verified Stage 1 draft safely
        }
      }
    }

    return NextResponse.json({
      reply: finalPayload.reply,
      edits: finalPayload.edits,
      referencedFiles: repoCtx.referencedFiles,
      activeSkills: skillsContext.activeSkillNames,
      modelsUsed,
      attempts,
      pipelineMode,
      draftCount,
    });
  } catch (err) {
    return jsonError(400, err);
  }
}
