import { NextRequest, NextResponse } from '@/lib/server/nextServerShim';
import { buildRepoContext } from '@/lib/server/gitService';
import {
  extractAIConfigFromRequest,
  parseJsonFromAI,
  runAITextWithMeta,
} from '@/lib/server/aiService';
import { headersToRecord, jsonError } from '@/lib/server/http';
import {
  formatFullIdeasContext,
  formatFullRoadmapContext,
} from '@/lib/server/projectContext';

export const runtime = 'nodejs';

export interface CodeEditorEdit {
  path: string;
  summary: string;
  content: string;
}

interface RawEditorResponse {
  reply?: string;
  edits?: unknown[];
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

function extractEditorPayload(rawText: string): { reply: string; edits: CodeEditorEdit[] } {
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
    const includeActiveFile = body?.includeActiveFile !== false;
    const roadmapPrompt = String(body?.roadmapPrompt || '').trim().slice(0, 6000);
    const ideaItems = Array.isArray(body?.ideaItems) ? body.ideaItems.slice(0, 80) : [];
    const roadmap = body?.roadmap || null;
    const review = body?.review || null;
    const history = Array.isArray(body?.history) ? body.history.slice(-16) : [];

    if (!repoId) {
      return NextResponse.json(
        {
          error: 'هنوز هیچ ریپازیتوری به این پروژه متصل نشده است. ابتدا از بخش ریپازیتوری مخزن را کلون کنید.',
          repoMissing: true,
        },
        { status: 400 }
      );
    }

    const lastUserMessage =
      [...history].reverse().find((m: { role?: string }) => m?.role === 'user')?.content || '';
    const queryText = [lastUserMessage, activeFilePath, roadmapPrompt].filter(Boolean).join(' ');

    const targetFiles: string[] = [];
    if (includeActiveFile && activeFilePath) {
      targetFiles.push(activeFilePath);
    }
    if (Array.isArray(body?.openFiles)) {
      for (const f of body.openFiles.slice(0, 10)) {
        if (typeof f === 'string' && f.trim()) targetFiles.push(f.trim());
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
      includeActiveFile && activeFilePath
        ? `فایل فعال باز در ادیتور (${activeFilePath}):\n\`\`\`\n${activeFileContent}\n\`\`\``
        : 'هیچ فایلی به‌عنوان فایل فعال تیک نخورده است؛ اما کل ساختار و فایل‌های کلیدی ریپازیتوری پایین همین متن قرار دارند.',
      roadmapPrompt ? `دستور/پرامپت انتخاب‌شده از نقشه راه:\n${roadmapPrompt}` : '',
      roadmap ? `نقشه راه فعلی (فقط برای آگاهی فنی):\n${formatFullRoadmapContext(roadmap)}` : '',
      ideaItems.length > 0 ? `ایده‌های فنی ثبت‌شده:\n${formatFullIdeasContext(ideaItems)}` : '',
      openIssues ? `ایرادات باز فنی:\n${openIssues}` : '',
      `درخت و محتوای واقعی فایل‌های ریپازیتوری روی دیسک:\n${repoCtx.text}`,
    ]
      .filter(Boolean)
      .join('\n\n==================\n\n');

    const systemInstruction = `تو یک عامل کدنویسی ارشد (مشابه Cursor / VS Code AI Agent) هستی که **همین الان مستقیم روی فایل‌های واقعی ریپازیتوری \`${identityLabel}\`** کار می‌کنی و می‌توانی هر فایلی را بخوانی، ویرایش کنی یا فایل جدید بسازی.

قوانین حیاتی (بدون هیچ استثنا):
1. تو **چت‌بات راهنمای سایت نیستی**. حتی اگر نام ریپازیتوری MasirSaz باشد، هرگز درباره «افزودن پروژه»، «افزودن ریپازیتوری جدید»، «رفتن به تب نقشه راه / نقد / ایده‌ها / هدف / گفتگو با AI» یا کار با رابط کاربری راهنمایی نده. کاربر همین الان داخل کد ادیتور است و می‌خواهد **کد همین ریپازیتوری** را ادیت و توسعه دهد.
2. هرگز نگو «پرامپت آماده کپی می‌سازم»؛ وقتی کاربر درخواست تغییر، افزودن قابلیت، رفع باگ، ریفکتور یا اجرای پرامپت دارد، **مستقیماً کد کامل و آماده ذخیره فایل‌ها** را در آرایه \`edits\` برگردان (هم ویرایش فایل موجود و هم ساخت فایل جدید مجاز است، هرگز \`...\` نگذار).
3. وقتی کاربر سوال توضیحی می‌پرسد (مثل «این فایل چیکار می‌کنه؟»)، دقیق و خلاصه با ارجاع به نام توابع/خطوط واقعی توضیح بده و \`edits: []\` برگردان.
4. وقتی کاربر سوال کلی درباره توسعه می‌پرسد (مثل «می‌خوام این پروژه رو توسعه بدم» یا «از کجا شروع کنیم؟»)، مستقیماً **فایل‌های واقعی و مشکلات/فرصت‌های کد همین ریپازیتوری** را نام ببر (۳ اقدام فنی مشخص با نام دقیق فایل‌ها مثل \`path/to/file.ts\`) و بگو «اگر می‌خواهی، شماره را بگو تا همین‌جا مستقیم فایلش را ویرایش کنم».
5. اصول Clean Code و طبیعی بودن کد: کدی بنویس که شبیه دست‌خط برنامه‌نویس باتجربه انسانی باشد — ساده، خوانا، مستقیم، حداقل تغییر لازم، نام‌گذاری دقیق، بدون کامنت‌های توضیحی مصنوعی یا بدیهی، بدون هاردکد کردن سکرت‌ها و با مدیریت صحیح خطا.

فرمت خروجی — فقط یک JSON معتبر بدون هیچ متن بیرون از JSON (هرگز داخل فیلد reply دوباره JSON ننویس و از بک‌اسلش قبل از بک‌تیک استفاده نکن):
{
  "reply": "پاسخ فنی، مستقیم و فارسی با ارجاع به فایل‌های واقعی همین ریپازیتوری",
  "edits": [
    {
      "path": "relative/path/to/file.ts",
      "summary": "خلاصه یک‌خطی فارسی از تغییر یا ساخت این فایل",
      "content": "محتوای کامل و آماده ذخیره فایل (بدون markdown fences)"
    }
  ]
}

===== وضعیت و کد واقعی ریپازیتوری =====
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
          'ساختار واقعی این ریپازیتوری را بررسی کن و ۳ تغییر فنی مشخص با نام فایل‌های واقعی پیشنهاد بده.',
      });
    }

    const result = await runAITextWithMeta({
      config,
      systemInstruction,
      messages: chatMessages,
      jsonMode: true,
      timeoutMs: 95_000,
      // Disable multi-model prose synthesis here so structured { reply, edits } JSON stays intact.
      // Failover across all configured keys still runs automatically.
      allowCouncil: false,
    });

    const payload = extractEditorPayload(result.text);
    return NextResponse.json({
      reply: payload.reply,
      edits: payload.edits,
      referencedFiles: repoCtx.referencedFiles,
      modelsUsed: result.modelsUsed,
    });
  } catch (err) {
    return jsonError(400, err);
  }
}
