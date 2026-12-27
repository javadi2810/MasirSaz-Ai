import { NextRequest, NextResponse } from '@/lib/server/nextServerShim';
import { buildCompactRepoContext } from '@/lib/server/gitService';
import {
  extractAIConfigFromRequest,
  runAITextWithMeta,
  type ChatMessageInput,
} from '@/lib/server/aiService';
import {
  createKeepAliveNdjsonResponse,
  headersToRecord,
  jsonError,
  wantsKeepAliveStream,
} from '@/lib/server/http';
import {
  formatBackendAnalysisContext,
  formatFullGoalsContext,
  formatFullIdeasContext,
  formatFullReviewContext,
  formatFullRoadmapContext,
  formatProjectProgressSnapshot,
  formatSyncReportContext,
} from '@/lib/server/projectContext';
import type { ChatArtifact, ChatArtifactKind } from '@/types';
import {
  extractImageBlockFromReply,
  inferFallbackImageRequest,
} from '@/lib/chatImageHelper';

export const runtime = 'nodejs';

const VALID_KINDS = new Set<ChatArtifactKind>([
  'json',
  'markdown',
  'html',
  'pdf_html',
  'csv',
  'svg',
  'text',
  'code',
]);

const DEFAULT_MIME_BY_KIND: Record<ChatArtifactKind, string> = {
  json: 'application/json;charset=utf-8',
  markdown: 'text/markdown;charset=utf-8',
  html: 'text/html;charset=utf-8',
  pdf_html: 'text/html;charset=utf-8',
  csv: 'text/csv;charset=utf-8',
  svg: 'image/svg+xml;charset=utf-8',
  text: 'text/plain;charset=utf-8',
  code: 'text/plain;charset=utf-8',
};

function sanitizeArtifactFilename(raw: string, kind: ChatArtifactKind): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[\\/:*?"<>|\0]/g, '-')
    .replace(/\s+/g, '-')
    .slice(0, 72);
  if (cleaned) return cleaned;
  const extMap: Record<ChatArtifactKind, string> = {
    json: 'json',
    markdown: 'md',
    html: 'html',
    pdf_html: 'html',
    csv: 'csv',
    svg: 'svg',
    text: 'txt',
    code: 'txt',
  };
  return `masirsaz-file.${extMap[kind]}`;
}

/**
 * Extracts optional structured artifact blocks emitted by the AI as:
 * ```masirsaz-artifact
 * {"filename":"...","kind":"json|markdown|html|pdf_html|csv|svg|text|code","title":"...","content":"..."}
 * ```
 * and optional image requests as:
 * ```masirsaz-image
 * {"prompt":"...","aspectRatio":"16:9"}
 * ```
 */
function extractArtifactsAndImagePrompt(rawReply: string): {
  cleanReply: string;
  artifacts: ChatArtifact[];
  imageRequest: { prompt: string; aspectRatio: string } | null;
} {
  const artifacts: ChatArtifact[] = [];
  let imageRequest: { prompt: string; aspectRatio: string } | null = null;

  let cleanReply = rawReply.replace(
    /```masirsaz-artifact\s*([\s\S]*?)```/gi,
    (_full, jsonBody: string) => {
      try {
        const parsed = JSON.parse(jsonBody.trim()) as Record<string, unknown>;
        const rawKind = String(parsed.kind || 'text').toLowerCase() as ChatArtifactKind;
        const kind: ChatArtifactKind = VALID_KINDS.has(rawKind) ? rawKind : 'text';
        const content = String(parsed.content ?? '');
        if (!content.trim() || artifacts.length >= 4) return '';
        const filename = sanitizeArtifactFilename(String(parsed.filename || ''), kind);
        artifacts.push({
          id: `art_${Date.now().toString(36)}_${artifacts.length}`,
          filename,
          mimeType:
            typeof parsed.mimeType === 'string' && parsed.mimeType.trim()
              ? parsed.mimeType.trim()
              : DEFAULT_MIME_BY_KIND[kind],
          kind,
          title: typeof parsed.title === 'string' ? parsed.title.trim().slice(0, 90) : filename,
          content: content.slice(0, 90_000),
        });
        return '';
      } catch {
        return _full;
      }
    }
  );

  const extractedImg = extractImageBlockFromReply(cleanReply);
  cleanReply = extractedImg.cleanReply;
  imageRequest = extractedImg.imageRequest;

  return {
    cleanReply: cleanReply.trim(),
    artifacts,
    imageRequest,
  };
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const reqHeaders = headersToRecord(req.headers);
  const useKeepAlive = wantsKeepAliveStream(req.headers);

  const runWork = async () => {
    const config = extractAIConfigFromRequest(reqHeaders, body?.aiConfig);
    const projectName = String(body?.projectName || 'پروژه').slice(0, 120);
    const mainGoal = String(body?.mainGoal || '').slice(0, 6000);
    const ideas = String(body?.ideas || '').slice(0, 8000);
    const goals = Array.isArray(body?.goals) ? body.goals.slice(0, 40) : [];
    const ideaItems = Array.isArray(body?.ideaItems) ? body.ideaItems.slice(0, 80) : [];
    const review = body?.review || null;
    const repoMeta = body?.repoMeta || undefined;
    const lastSyncReport = body?.lastSyncReport || null;
    const repoId = typeof body?.repoId === 'string' ? body.repoId : undefined;
    const roadmap = body?.roadmap || null;
    const history = Array.isArray(body?.history)
      ? (body.history as ChatMessageInput[]).slice(-20)
      : [];

    if (history.length === 0) {
      throw Object.assign(new Error('پیامی برای ارسال وجود ندارد.'), { statusCode: 400 });
    }

    const latestUserText =
      [...history].reverse().find((m) => m.role === 'user')?.content || '';

    const repoCtx = await buildCompactRepoContext(repoId, {
      queryText: [
        latestUserText,
        ...history.slice(-3).map((m) => String(m.content || '').slice(0, 300)),
      ].join(' '),
      maxSnippets: 12,
      maxCharsPerSnippet: 3_600,
      maxTotalChars: 34_000,
    });

    if (repoId && repoCtx.missing) {
      throw Object.assign(
        new Error(
          'فایل‌های این ریپازیتوری روی سرور یافت نشد. لطفاً از تب «ریپازیتوری» دوباره کلون یا Pull کنید تا هوش مصنوعی کد واقعی را ببیند.'
        ),
        { statusCode: 404, repoMissing: true }
      );
    }

    const progressSnapshot = formatProjectProgressSnapshot({
      repoId,
      goals,
      ideaItems,
      roadmap,
      review,
      repoMeta,
    });
    const fullGoals = formatFullGoalsContext(goals);
    const fullRoadmap = formatFullRoadmapContext(roadmap).slice(0, 10_000);
    const fullIdeas = formatFullIdeasContext(ideaItems).slice(0, 6_000);
    const fullReview = formatFullReviewContext(review).slice(0, 5_000);
    const backendSummary =
      review && typeof review === 'object'
        ? formatBackendAnalysisContext((review as { backendAnalysis?: unknown }).backendAnalysis)
        : '';
    const syncNote = formatSyncReportContext(lastSyncReport);

    const systemInstruction = `تو معمار نرم‌افزار ارشد، مشاور محصول و دستیار اجرایی پروژه «${projectName}» هستی.
تو به خلاصه هوشمند و کم‌مصرف کل پروژه دسترسی داری: هدف اصلی سایت، وضعیت پیشرفت فعلی (الان کجاییم و چقدر رفته شده)، نقشه راه، ایده‌ها، نقد و ایرادات، و ساختار واقعی ریپازیتوری.

قابلیت‌های ویژه تولید فایل و تصویر (بسیار مهم!):
1. هر وقت کاربر از تو خواست **فایلی بسازی** (مثلاً JSON، PDF، گزارش کامل، Markdown، CSV، HTML، SVG، کد، چک‌لیست...) علاوه بر توضیح کوتاه فارسی، حتماً فایل را داخل این بلوک قرار بده تا برای کاربر به صورت **کارت قابل دانلود** نمایش داده شود:
\`\`\`masirsaz-artifact
{"filename":"report.json","kind":"json","title":"عنوان فارسی فایل","content":"محتوای کامل فایل"}
\`\`\`
مقدار \`kind\` می‌تواند یکی از این‌ها باشد: \`json\`, \`markdown\`, \`html\`, \`pdf_html\`, \`csv\`, \`svg\`, \`text\`, \`code\`.
برای ساخت **PDF**، از \`kind: "pdf_html"\` استفاده کن و متن یا HTML تمیز و فارسی (RTL) در \`content\` بگذار تا دکمه دانلود/چاپ PDF فعال شود.
برای ساخت **گرافیک برداری/لوگو/دیاگرام**، می‌توانی از \`kind: "svg"\` استفاده کنی (حتی بدون هزینه اضافی!).
2. هر وقت کاربر خواست **یک تصویر/عکس تولید شود** یا **عکسی را که پیوست کرده ادیت، روتوش، زیباسازی، تغییر پس‌زمینه یا آماده چاپ کند** (حتی اگر در پیام جدید فقط گفت «انجام بده خب»، «بساز» یا «شروع کن»)، **هرگز فقط قول متنی نده!** علاوه بر یک جمله کوتاه فارسی، حتماً فوراً این بلوک را در پاسخ بگذار تا رابط کاربری از طریق کلیدهای اختصاصی تصویرساز کاربر تصویر نهایی را تولید کند و دکمه دانلود PNG نمایش دهد:
\`\`\`masirsaz-image
{"prompt":"توضیح دقیق و سینمایی به انگلیسی برای تولید یا ادیت عکس پیوست‌شده (در صورت ادیت پرتره حتماً حفظ دقیق چهره، هویت و ژست سوژه و ارتقای نورپردازی و کیفیت چاپی را ذکر کن)","aspectRatio":"3:4"}
\`\`\`

قوانین پاسخ:
1. فارسی روان، ساختاریافته و حرفه‌ای بنویس.
2. همیشه دقیق بگو الان کجای کاریم و فقط به فایل‌های واقعی موجود استناد کن.
3. برای درخواست‌های پیاده‌سازی، پرامپت آماده کپی و پیام کامیت استاندارد بنویس.
4. اگر ریپازیتوری متصل است، هرگز به کاربر نگو «پروژه جدید بساز» یا «افزودن ریپازیتوری بزن»؛ اگر کاربر می‌خواهد کدها را مستقیم روی فایل‌ها ادیت کند، کوتاه بگو دکمه «کد ادیتور» کنار نشان masirSaz را بزند تا مستقیم فایل‌ها را ویرایش کند.

وضعیت لحظه‌ای پروژه:
${progressSnapshot}

هدف اصلی وب‌سایت:
${mainGoal || '(هنوز ثبت نشده)'}

اهداف کلیدی:
${fullGoals}

استراتژی:
${ideas || 'ثبت نشده'}

ایده‌ها:
${fullIdeas}

نقد و ایرادات:
${fullReview}
${backendSummary ? `\n${backendSummary}` : ''}
${syncNote ? `\n${syncNote}` : ''}

نقشه راه فعلی:
${fullRoadmap}

زمینه بهینه‌شده ریپازیتوری:
${repoCtx.text}`;

    const { text: rawReply, modelsUsed } = await runAITextWithMeta({
      config,
      systemInstruction,
      allowCouncil: true,
      messages: history.map((m) => ({
        role: m.role === 'assistant' ? 'assistant' : 'user',
        content: String(m.content || '').slice(0, 8000),
        attachments: m.attachments,
      })),
    });

    const extracted = extractArtifactsAndImagePrompt(rawReply);
    const { cleanReply, artifacts } = extracted;
    const imageRequest =
      extracted.imageRequest ||
      inferFallbackImageRequest({
        cleanReply,
        history,
      });

    return {
      reply: cleanReply || (artifacts.length > 0 ? 'فایل درخواستی ساخته شد و آماده دانلود است.' : rawReply),
      referencedFiles: repoCtx.referencedFiles,
      artifacts,
      imageRequest,
      modelsUsed,
    };
  };

  if (useKeepAlive) {
    return createKeepAliveNdjsonResponse(runWork);
  }

  try {
    const payload = await runWork();
    return NextResponse.json(payload);
  } catch (err) {
    const status =
      typeof (err as { statusCode?: number })?.statusCode === 'number'
        ? (err as { statusCode: number }).statusCode
        : 400;
    if ((err as { repoMissing?: boolean })?.repoMissing) {
      return NextResponse.json(
        {
          error: err instanceof Error ? err.message : 'فایل‌های ریپازیتوری یافت نشد.',
          repoMissing: true,
        },
        { status }
      );
    }
    return jsonError(status, err);
  }
}
