export interface ImageAttachmentLike {
  kind?: string;
  mimeType?: string;
  data?: string;
}

export interface ParsedImageRequest {
  prompt: string;
  aspectRatio: '16:9' | '1:1' | '4:3' | '3:4' | '9:16';
}

const VALID_RATIOS = new Set<ParsedImageRequest['aspectRatio']>([
  '16:9',
  '1:1',
  '4:3',
  '3:4',
  '9:16',
]);

function normalizeAspectRatio(raw: unknown, fallback: ParsedImageRequest['aspectRatio'] = '16:9'): ParsedImageRequest['aspectRatio'] {
  const s = String(raw || '').trim();
  if (VALID_RATIOS.has(s as ParsedImageRequest['aspectRatio'])) {
    return s as ParsedImageRequest['aspectRatio'];
  }
  return fallback;
}

function parseLooseImageJson(rawBody: string): ParsedImageRequest | null {
  const trimmed = rawBody.trim();
  if (!trimmed) return null;

  // Attempt strict parse first, then strip trailing commas
  for (const candidate of [
    trimmed,
    trimmed.replace(/,\s*([}\]])/g, '$1'),
  ]) {
    try {
      const parsed = JSON.parse(candidate) as Record<string, unknown>;
      // Avoid confusing artifact blocks with image blocks
      if (parsed.filename || parsed.kind || parsed.content) return null;
      const prompt = String(parsed.prompt || '').trim().slice(0, 1000);
      if (prompt) {
        return {
          prompt,
          aspectRatio: normalizeAspectRatio(parsed.aspectRatio || parsed.aspect_ratio, '16:9'),
        };
      }
    } catch {
      // Try next strategy
    }
  }

  // Regex fallback for mildly malformed JSON emitted by custom/OSS models
  const promptMatch = trimmed.match(/"prompt"\s*:\s*"((?:\\.|[^"\\])+)"/);
  if (promptMatch && promptMatch[1]) {
    const prompt = promptMatch[1]
      .replace(/\\"/g, '"')
      .replace(/\\n/g, ' ')
      .trim()
      .slice(0, 1000);
    const ratioMatch = trimmed.match(/"aspect_?[Rr]atio"\s*:\s*"([^"]+)"/);
    if (prompt) {
      return {
        prompt,
        aspectRatio: normalizeAspectRatio(ratioMatch?.[1], '16:9'),
      };
    }
  }

  return null;
}

/**
 * Extracts a ```masirsaz-image block (including unclosed trailing fences or
 * stray ```json prompt-only blocks emitted by OSS models) from an AI reply.
 */
export function extractImageBlockFromReply(rawReply: string): {
  cleanReply: string;
  imageRequest: ParsedImageRequest | null;
} {
  let imageRequest: ParsedImageRequest | null = null;

  let cleanReply = rawReply.replace(
    /```masirsaz-image\s*([\s\S]*?)```/gi,
    (_full, jsonBody: string) => {
      const parsed = parseLooseImageJson(jsonBody);
      if (parsed) {
        if (!imageRequest) imageRequest = parsed;
        return '';
      }
      return '';
    }
  );

  // Handle unclosed trailing ```masirsaz-image block
  if (!imageRequest) {
    cleanReply = cleanReply.replace(
      /```masirsaz-image\s*(\{[\s\S]*)$/gi,
      (_full, jsonBody: string) => {
        const parsed = parseLooseImageJson(jsonBody);
        if (parsed) {
          imageRequest = parsed;
          return '';
        }
        return _full;
      }
    );
  }

  // Handle models that wrapped the image request inside ```json instead of ```masirsaz-image
  if (!imageRequest) {
    cleanReply = cleanReply.replace(
      /```json\s*(\{[\s\S]*?\})\s*```/gi,
      (_full, jsonBody: string) => {
        const parsed = parseLooseImageJson(jsonBody);
        if (parsed && /"aspect_?[Rr]atio"/.test(jsonBody)) {
          imageRequest = parsed;
          return '';
        }
        return _full;
      }
    );
  }

  return {
    cleanReply: cleanReply.trim(),
    imageRequest,
  };
}

/**
 * Detects when an assistant text reply promises or claims to edit/generate an image
 * (e.g. "حتماً؛ عکس را به یک پرتره شیک و مناسب چاپ تبدیل می‌کنم...").
 */
export function looksLikeImagePromise(text: string): boolean {
  const s = String(text || '').trim();
  if (!s) return false;

  const hasImageNoun =
    /(عکس|تصویر|پرتره|پوستر|بنر|پس[‌\s]?زمینه|بک[‌\s]?گراند|مناسب\s*چاپ|photo|image|portrait|poster|banner)/i.test(s);
  if (!hasImageNoun) return false;

  const isCodeDiscussion =
    /(فایل|\.tsx|\.ts|\.css|\.html|کامپوننت|تگ\s*img|کد\s*زیر|اسکریپت)/i.test(s) &&
    !/(تولید\s*تصویر|ویرایش\s*(?:عکس|تصویر)|ادیت\s*(?:عکس|تصویر)|پرتره\s*شیک)/i.test(s);
  if (isCodeDiscussion) return false;

  return /(تبدیل\s*می[‌\s]?کنم|ادیت\s*می[‌\s]?کنم|ویرایش\s*می[‌\s]?کنم|روتوش\s*می[‌\s]?کنم|تولید\s*می[‌\s]?کنم|می[‌\s]?سازم|آماده\s*می[‌\s]?کنم|بهبود\s*می[‌\s]?دهم|طراحی\s*می[‌\s]?کنم|در\s*حال\s*(?:تولید|ویرایش|ادیت|ساخت|آماده[‌\s]?سازی)|i['’]?ll\s+(?:edit|generate|create|transform|retouch)|i\s+am\s+(?:editing|generating|creating))/i.test(
    s
  );
}

export function looksLikeShortConfirmation(text: string): boolean {
  const s = String(text || '').trim();
  if (!s || s.length > 60) return false;
  return /^(انجام(?:ش)?\s*بده|بساز(?:ش)?|ادیت(?:ش)?\s*کن|شروع\s*کن|بزن|اوکی|باشه|آره|اره|بله|همونو|درست(?:ش)?\s*کن|تایید|تأیید|خب\s*انجام\s*بده|do\s*it|go\s*ahead|yes|ok|okay)/i.test(
    s
  );
}

export function looksLikeImageUserIntent(latestText: string, hasRecentImage: boolean): boolean {
  const s = String(latestText || '').trim();
  if (!s) return hasRecentImage;
  if (hasRecentImage && looksLikeShortConfirmation(s)) return true;
  return /(عکس.*(?:ادیت|ویرایش|روتوش|تبدیل|قشنگ|شیک|چاپ|بساز|درست|تغییر|بهبود)|(?:ادیت|ویرایش|روتوش|تبدیل|تولید|ساخت).*(?:عکس|تصویر|پرتره|بنر|پوستر|کاپشن|موکاپ)|(?:تصویر|عکس|پرتره|بنر|پوستر).*(?:بساز|تولید|درست\s*کن|طراحی)|تغییر\s*پس[‌\s]?زمینه|حذف\s*پس[‌\s]?زمینه|edit\s+(?:my|this)\s+photo|generate\s+an?\s+image)/i.test(
    s
  );
}

export function findLatestImageAttachments(
  history: Array<{ role: string; attachments?: ImageAttachmentLike[] }>,
  maxLookback = 6
): Array<{ mimeType: string; data: string }> {
  const minIdx = Math.max(0, history.length - maxLookback);
  for (let i = history.length - 1; i >= minIdx; i -= 1) {
    const msg = history[i];
    if (msg.role !== 'user' || !Array.isArray(msg.attachments)) continue;
    const imgs = msg.attachments
      .filter((a) => a.kind === 'image' && Boolean(a.data) && Boolean(a.mimeType))
      .slice(0, 3)
      .map((a) => ({ mimeType: a.mimeType as string, data: a.data as string }));
    if (imgs.length > 0) return imgs;
  }
  return [];
}

/**
 * Infers a fallback aspect ratio from Persian/English conversation context.
 */
export function inferAspectRatioFromText(text: string, hasReferenceImage: boolean): ParsedImageRequest['aspectRatio'] {
  if (/(9:16|استوری|ریلز|vertical|story|reel)/i.test(text)) return '9:16';
  if (/(3:4|پرتره|چاپ|پوستر|عمودی|portrait|print)/i.test(text)) return '3:4';
  if (/(1:1|مربع|آواتار|پروفایل|لوگو|square|avatar|logo)/i.test(text)) return '1:1';
  if (/(4:3)/i.test(text)) return '4:3';
  if (/(16:9|بنر|افقی|کاپشن|دسکتاپ|banner|landscape|hero)/i.test(text)) return '16:9';
  return hasReferenceImage ? '3:4' : '16:9';
}

/**
 * When a text-only model forgets to emit ```masirsaz-image and instead replies
 * with a promise like "حتماً؛ عکس را به یک پرتره شیک و مناسب چاپ تبدیل می‌کنم",
 * synthesize the real image request so the UI immediately executes it with the
 * user's dedicated image key(s) and reference photo.
 */
export function inferFallbackImageRequest(params: {
  cleanReply: string;
  history: Array<{ role: string; content: string; attachments?: ImageAttachmentLike[] }>;
}): ParsedImageRequest | null {
  const recentWindow = params.history.slice(-6);
  const hasRecentImage = findLatestImageAttachments(recentWindow, 6).length > 0;
  const userTexts = recentWindow
    .filter((m) => m.role === 'user')
    .map((m) => String(m.content || '').trim())
    .filter(Boolean);
  const latestUserText = userTexts[userTexts.length - 1] || '';
  const combinedContext = [...userTexts, params.cleanReply].join('\n');

  const modelPromised = looksLikeImagePromise(params.cleanReply);
  const userWantsImage =
    looksLikeImageUserIntent(latestUserText, hasRecentImage) ||
    userTexts.some((t) => looksLikeImageUserIntent(t, hasRecentImage));

  if (!modelPromised) return null;
  if (!hasRecentImage && !userWantsImage) return null;

  const aspectRatio = inferAspectRatioFromText(combinedContext, hasRecentImage);
  const trimmedContext = userTexts
    .filter((t) => !looksLikeShortConfirmation(t))
    .slice(-2)
    .join(' | ')
    .slice(0, 320);

  const prompt = hasRecentImage
    ? `Professionally edit and transform the attached photo into a polished, high-resolution, print-ready portrait. Strictly preserve the exact face, identity, expression, glasses/hair, outfit details, and natural pose of the subject. Apply refined studio-grade editorial lighting, balanced natural skin tones, crisp detail, clean softly blurred background bokeh, and rich tasteful color grading with no artificial distortion.${
        trimmedContext ? ` User request context: ${trimmedContext}` : ''
      }`
    : `Create a high-resolution, polished, visually compelling image fulfilling this request: ${
        trimmedContext || params.cleanReply.slice(0, 300)
      }`;

  return { prompt, aspectRatio };
}
