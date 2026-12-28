import fs from 'node:fs/promises';
import { NextRequest, NextResponse } from '@/lib/server/nextServerShim';
import { buildRepoContext, resolveSafeFileInRepo } from '@/lib/server/gitService';
import {
  buildProviderCandidates,
  clearCandidateCooldown,
  extractAIConfigFromRequest,
  markCandidateCooldown,
  parseJsonFromAI,
  runSingleAIText,
  type AIAttemptTrace,
  type AIConfigInput,
  type ChatAttachmentInput,
} from '@/lib/server/aiService';
import {
  createKeepAliveNdjsonResponse,
  headersToRecord,
  jsonError,
  wantsKeepAliveStream,
} from '@/lib/server/http';
import {
  formatFullIdeasContext,
  formatFullRoadmapContext,
} from '@/lib/server/projectContext';
import { formatEditorSkillsContext } from '@/lib/editorSkills';
import {
  extensionForImageMime,
  generateImageBuffer,
  isNonRetryableKeyError,
  normalizeAspectRatio,
  type AllowedImageAspectRatio,
} from '@/lib/server/imageGenService';
import { saveRepoBinaryFile } from '@/lib/server/repoEditorService';
import {
  detectReferencedIconSpecs,
  generateIconBuffer,
  isIconOrFaviconPath,
} from '@/lib/server/pwaIconService';
import { isSensitiveRepoFile } from '@/lib/server/fileTypes';
import { ensureRunnableProjectFiles } from '@/lib/server/runnableScaffold';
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

export interface CodeEditorImageRequest {
  path: string;
  prompt: string;
  aspectRatio: AllowedImageAspectRatio;
  alt: string;
}

export interface CodeEditorGeneratedImage {
  path: string;
  prompt: string;
  aspectRatio: AllowedImageAspectRatio;
  alt: string;
  mimeType: string;
  size: number;
  rawUrl: string;
}

export interface CodeEditorDeleteRequest {
  path: string;
  reason?: string;
}

interface RawEditorResponse {
  reply?: string;
  edits?: unknown[];
  images?: unknown[];
  deletes?: unknown[];
}

export interface ParsedEditorDraft {
  label: string;
  cfg: AIConfigInput;
  reply: string;
  edits: CodeEditorEdit[];
  images: CodeEditorImageRequest[];
  deletes?: CodeEditorDeleteRequest[];
  rawText: string;
}

export function sanitizeEditorEdits(rawEdits: unknown): CodeEditorEdit[] {
  if (!Array.isArray(rawEdits)) return [];
  const cleaned: CodeEditorEdit[] = [];
  for (const item of rawEdits.slice(0, 100)) {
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
    const summary = String(obj.summary || 'ویرایش فایل').trim().slice(0, 260);
    cleaned.push({
      path: relPath,
      summary,
      content: obj.content,
    });
  }
  return cleaned;
}

export function sanitizeEditorImages(rawImages: unknown): CodeEditorImageRequest[] {
  if (!Array.isArray(rawImages)) return [];
  const cleaned: CodeEditorImageRequest[] = [];
  const seen = new Set<string>();
  for (const item of rawImages.slice(0, 60)) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as {
      path?: unknown;
      prompt?: unknown;
      aspectRatio?: unknown;
      alt?: unknown;
    };
    let relPath = String(obj.path || '')
      .replace(/\\/g, '/')
      .replace(/^\/+/, '')
      .trim();
    const prompt = String(obj.prompt || '').trim().slice(0, 4000);
    if (!relPath || !prompt || relPath.includes('\0')) continue;
    const segments = relPath.split('/');
    if (segments.some((s) => !s || s === '..' || s === '.git' || s === '.masirsaz-meta.json')) {
      continue;
    }
    if (!/\.(png|jpe?g|webp)$/i.test(relPath)) {
      relPath = `${relPath.replace(/\.[a-z0-9]+$/i, '')}.png`;
    }
    if (seen.has(relPath)) continue;
    seen.add(relPath);
    cleaned.push({
      path: relPath,
      prompt,
      aspectRatio: normalizeAspectRatio(obj.aspectRatio),
      alt: String(obj.alt || '').trim().slice(0, 220),
    });
  }
  return cleaned;
}

export function sanitizeEditorDeletes(rawDeletes: unknown): CodeEditorDeleteRequest[] {
  if (!Array.isArray(rawDeletes)) return [];
  const cleaned: CodeEditorDeleteRequest[] = [];
  const seen = new Set<string>();
  for (const item of rawDeletes.slice(0, 60)) {
    const rawPath =
      typeof item === 'string'
        ? item
        : item && typeof item === 'object'
        ? (item as { path?: unknown }).path
        : '';
    const relPath = String(rawPath || '')
      .replace(/\\/g, '/')
      .replace(/^(?:\.\/)+/, '')
      .replace(/^\/+|\/+$/g, '')
      .trim();
    if (!relPath || relPath.includes('\0')) continue;
    const segments = relPath.split('/');
    if (segments.some((s) => !s || s === '.' || s === '..' || s.toLowerCase() === '.git' || s === '.masirsaz-meta.json')) {
      continue;
    }
    if (isSensitiveRepoFile(relPath)) continue;
    if (seen.has(relPath)) continue;
    seen.add(relPath);
    const reason =
      item && typeof item === 'object'
        ? String((item as { reason?: unknown; summary?: unknown }).reason || (item as { summary?: unknown }).summary || '').trim().slice(0, 220)
        : '';
    cleaned.push({ path: relPath, reason: reason || 'حذف فایل یا پوشه طبق درخواست کاربر' });
  }
  return cleaned;
}

function decodeJsonStringSegment(raw: string): string {
  let out = '';
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (ch !== '\\') {
      out += ch;
      continue;
    }
    const next = raw[i + 1];
    if (next === undefined) break;
    i += 1;
    if (next === 'n') out += '\n';
    else if (next === 'r') out += '\r';
    else if (next === 't') out += '\t';
    else if (next === 'b') out += '\b';
    else if (next === 'f') out += '\f';
    else if (next === '"') out += '"';
    else if (next === '\\') out += '\\';
    else if (next === '/') out += '/';
    else if (next === 'u' && /^[0-9a-fA-F]{4}$/.test(raw.slice(i + 1, i + 5))) {
      out += String.fromCharCode(parseInt(raw.slice(i + 1, i + 5), 16));
      i += 4;
    } else {
      out += next;
    }
  }
  return out;
}

function readTolerantJsonString(
  src: string,
  openQuoteIdx: number,
  escapedDelim = false
): { value: string; endIdx: number } | null {
  if (escapedDelim) {
    if (src[openQuoteIdx] !== '\\' || src[openQuoteIdx + 1] !== '"') return null;
    let i = openQuoteIdx + 2;
    while (i < src.length) {
      if (src[i] === '\\' && src[i + 1] === '\\') {
        i += 2;
        continue;
      }
      if (src[i] === '\\' && src[i + 1] === '"') {
        return {
          value: decodeJsonStringSegment(src.slice(openQuoteIdx + 2, i).replace(/\\"/g, '"')),
          endIdx: i + 1,
        };
      }
      i += 1;
    }
    return null;
  }

  if (src[openQuoteIdx] !== '"') return null;
  let i = openQuoteIdx + 1;
  while (i < src.length) {
    const ch = src[i];
    if (ch === '\\') {
      i += 2;
      continue;
    }
    if (ch === '"') {
      return { value: decodeJsonStringSegment(src.slice(openQuoteIdx + 1, i)), endIdx: i };
    }
    i += 1;
  }
  return null;
}

function readJsonFieldValue(
  src: string,
  key: string,
  fromIdx: number,
  maxLookahead = 400
): { value: string; endIdx: number } | null {
  const re = new RegExp(`(?:\\\\)?"${key}(?:\\\\)?"\\s*:\\s*(\\\\)?"`, 'g');
  re.lastIndex = fromIdx;
  const m = re.exec(src);
  if (!m || m.index > fromIdx + maxLookahead) return null;
  const escapedDelim = m[1] === '\\';
  const quoteIdx = m.index + m[0].length - (escapedDelim ? 2 : 1);
  return readTolerantJsonString(src, quoteIdx, escapedDelim);
}

function salvageArrayField(src: string, key: string): unknown[] {
  const re = new RegExp(`(?:\\\\)?"${key}(?:\\\\)?"\\s*:\\s*\\[`);
  const m = re.exec(src);
  if (!m) return [];
  const start = m.index + m[0].length - 1;
  const usesEscapedQuotes = /^\[\s*(?:\{\s*)?\\"/.test(src.slice(start, start + 24));
  const rawTail = usesEscapedQuotes
    ? src.slice(start).replace(/\\\\|\\"/g, (tok) => (tok === '\\"' ? '"' : '\\'))
    : src.slice(start);
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = 0; i < rawTail.length; i += 1) {
    const ch = rawTail[i];
    if (inStr) {
      if (esc) {
        esc = false;
      } else if (ch === '\\') {
        esc = true;
      } else if (ch === '"') {
        inStr = false;
      }
      continue;
    }
    if (ch === '"') {
      inStr = true;
    } else if (ch === '[') {
      depth += 1;
    } else if (ch === ']') {
      depth -= 1;
      if (depth === 0) {
        const slice = rawTail.slice(0, i + 1);
        try {
          const parsed = parseJsonFromAI<unknown[]>(slice);
          return Array.isArray(parsed) ? parsed : [];
        } catch {
          return [];
        }
      }
    }
  }
  return [];
}

function salvageEditorPayloadFromBrokenJson(rawText: string): {
  reply: string;
  edits: CodeEditorEdit[];
  images: CodeEditorImageRequest[];
  deletes: CodeEditorDeleteRequest[];
} | null {
  const src = String(rawText || '');
  if (!src.includes('"path"') || !src.includes('"content"')) return null;

  const edits: CodeEditorEdit[] = [];
  const seenPaths = new Set<string>();
  const pathRe = /(?:\\)?"path(?:\\)?"\s*:\s*(\\)?"/g;
  let match: RegExpExecArray | null;

  while ((match = pathRe.exec(src)) !== null) {
    const escapedDelim = match[1] === '\\';
    const pathQuoteIdx = match.index + match[0].length - (escapedDelim ? 2 : 1);
    const pathField = readTolerantJsonString(src, pathQuoteIdx, escapedDelim);
    if (!pathField) continue;
    const summaryField = readJsonFieldValue(src, 'summary', pathField.endIdx + 1, 500);
    const contentStart = summaryField ? summaryField.endIdx + 1 : pathField.endIdx + 1;
    const contentField = readJsonFieldValue(src, 'content', contentStart, 800);
    if (!contentField) continue;
    if (seenPaths.has(pathField.value)) continue;
    seenPaths.add(pathField.value);
    edits.push({
      path: pathField.value,
      summary: summaryField?.value || 'ویرایش فایل',
      content: contentField.value,
    });
    pathRe.lastIndex = contentField.endIdx + 1;
  }

  const sanitizedEdits = sanitizeEditorEdits(edits);
  const sanitizedImages = sanitizeEditorImages(salvageArrayField(src, 'images'));
  const sanitizedDeletes = sanitizeEditorDeletes(salvageArrayField(src, 'deletes'));

  if (sanitizedEdits.length === 0 && sanitizedImages.length === 0 && sanitizedDeletes.length === 0) {
    return null;
  }

  const parts: string[] = [];
  if (sanitizedEdits.length > 0) parts.push(`${sanitizedEdits.length} فایل برای ساخت/ویرایش`);
  if (sanitizedImages.length > 0) parts.push(`${sanitizedImages.length} تصویر`);
  if (sanitizedDeletes.length > 0) parts.push(`${sanitizedDeletes.length} مورد برای حذف`);
  return {
    reply: `پیشنهاد هوش مصنوعی با موفقیت استخراج شد (${parts.join('، ')}).`,
    edits: sanitizedEdits,
    images: sanitizedImages,
    deletes: sanitizedDeletes,
  };
}

export function extractEditorPayload(rawText: string): {
  reply: string;
  edits: CodeEditorEdit[];
  images: CodeEditorImageRequest[];
  deletes: CodeEditorDeleteRequest[];
} {
  const fallbackText = String(rawText || '').trim();
  let parsed: RawEditorResponse | null = null;
  try {
    parsed = parseJsonFromAI<RawEditorResponse>(fallbackText);
  } catch {
    const salvaged = salvageEditorPayloadFromBrokenJson(fallbackText);
    if (salvaged) return salvaged;
    return { reply: fallbackText, edits: [], images: [], deletes: [] };
  }

  if (!parsed || typeof parsed !== 'object') {
    const salvaged = salvageEditorPayloadFromBrokenJson(fallbackText);
    if (salvaged) return salvaged;
    return { reply: fallbackText, edits: [], images: [], deletes: [] };
  }

  let reply = typeof parsed.reply === 'string' ? parsed.reply : '';
  let edits = sanitizeEditorEdits(parsed.edits);
  let images = sanitizeEditorImages(parsed.images);
  let deletes = sanitizeEditorDeletes(parsed.deletes);

  // Unwrap accidental double-wrapped JSON (e.g. { reply: "{\"reply\":\"...\",\"edits\":[...]}", edits: [] }).
  for (let depth = 0; depth < 3; depth += 1) {
    const candidate = reply.trim();
    if (!candidate) break;
    const looksWrapped =
      (candidate.startsWith('{') &&
        (candidate.includes('"reply"') || candidate.includes('"edits"') || candidate.includes('"deletes"'))) ||
      (candidate.startsWith('```') &&
        (candidate.includes('"reply"') || candidate.includes('"edits"') || candidate.includes('"deletes"')));
    if (!looksWrapped) break;
    try {
      const inner = parseJsonFromAI<RawEditorResponse>(candidate);
      if (!inner || typeof inner !== 'object') break;
      const hasReply = typeof inner.reply === 'string';
      const hasEdits = Array.isArray(inner.edits);
      const hasImages = Array.isArray(inner.images);
      const hasDeletes = Array.isArray(inner.deletes);
      if (!hasReply && !hasEdits && !hasImages && !hasDeletes) break;
      if (hasReply) {
        reply = inner.reply as string;
      }
      if (hasEdits) {
        const innerEdits = sanitizeEditorEdits(inner.edits);
        if (innerEdits.length > 0 && edits.length === 0) {
          edits = innerEdits;
        }
      }
      if (hasImages) {
        const innerImages = sanitizeEditorImages(inner.images);
        if (innerImages.length > 0 && images.length === 0) {
          images = innerImages;
        }
      }
      if (hasDeletes) {
        const innerDeletes = sanitizeEditorDeletes(inner.deletes);
        if (innerDeletes.length > 0 && deletes.length === 0) {
          deletes = innerDeletes;
        }
      }
    } catch {
      break;
    }
  }

  // If outer JSON parsed with empty edits but raw reply still contains serialized file edits, salvage them.
  if (edits.length === 0 && reply.includes('"path"') && reply.includes('"content"')) {
    const salvagedFromReply = salvageEditorPayloadFromBrokenJson(reply);
    if (salvagedFromReply && salvagedFromReply.edits.length > 0) {
      return {
        reply: salvagedFromReply.reply,
        edits: salvagedFromReply.edits,
        images: images.length > 0 ? images : salvagedFromReply.images,
        deletes: deletes.length > 0 ? deletes : salvagedFromReply.deletes,
      };
    }
  }

  if (
    typeof parsed.reply === 'string' ||
    Array.isArray(parsed.edits) ||
    Array.isArray(parsed.images) ||
    Array.isArray(parsed.deletes)
  ) {
    return {
      reply: reply.trim() || 'پیشنهاد آماده شد.',
      edits,
      images,
      deletes,
    };
  }

  const salvaged = salvageEditorPayloadFromBrokenJson(fallbackText);
  if (salvaged) return salvaged;
  return { reply: fallbackText, edits: [], images: [], deletes: [] };
}

function formatDraftEditsForReview(edits: CodeEditorEdit[]): string {
  return edits
    .map(
      (e, idx) =>
        `--- فایل ${idx + 1}: ${e.path} (${e.summary}) ---\n${e.content.slice(0, 80_000)}`
    )
    .join('\n\n');
}

export function pickStrongestEditorDraft(drafts: ParsedEditorDraft[]): ParsedEditorDraft {
  const withChanges = drafts.filter(
    (d) => d.edits.length > 0 || (d.deletes?.length || 0) > 0
  );
  if (withChanges.length > 0) {
    return withChanges[0];
  }
  return drafts[0];
}

async function ensureReferencedImagesQueued(params: {
  repoId: string;
  edits: CodeEditorEdit[];
  existingImages: CodeEditorImageRequest[];
  userRequest: string;
}): Promise<CodeEditorImageRequest[]> {
  const result = [...params.existingImages];
  const queued = new Set(result.map((img) => img.path.replace(/^\/+/, '').toLowerCase()));
  const queueAlt = (relPath: string, rawAlt: string, contextTitle: string) => {
    const clean = relPath
      .replace(/\\/g, '/')
      .replace(/^(?:\.\/)+/, '')
      .replace(/^\/+/, '')
      .trim();
    if (!clean || clean.includes('..') || clean.includes('\0') || clean.includes('?')) return;
    if (!/\.(png|jpe?g|webp)$/i.test(clean)) return;
    if (isIconOrFaviconPath(clean)) return;
    const key = clean.toLowerCase();
    if (queued.has(key)) return;
    queued.add(key);

    const stem = (clean.split('/').pop() || 'visual')
      .replace(/\.(png|jpe?g|webp)$/i, '')
      .replace(/[-_]+/g, ' ')
      .trim();
    const isHero = /hero|banner|cover|header|bg|background/i.test(clean);
    const isPortrait = /portrait|avatar|team|author|profile|story/i.test(clean);
    const aspectRatio: AllowedImageAspectRatio = isHero
      ? '16:9'
      : isPortrait
      ? '3:4'
      : '4:3';
    const subjectParts = [rawAlt, stem, contextTitle].filter(Boolean).join(', ');
    result.push({
      path: clean,
      prompt: `High-craft editorial photography or refined studio illustration for a modern website: ${subjectParts}. Crisp lighting, cohesive color palette, clean composition, no text, no watermarks, no UI overlays. Context: ${params.userRequest.slice(0, 220)}`,
      aspectRatio,
      alt: rawAlt || stem,
    });
  };

  const hasPublicDir = params.edits.some((e) => e.path.startsWith('public/'));
  const candidatesToCheck: Array<{ path: string; alt: string; title: string }> = [];

  for (const edit of params.edits) {
    if (!/\.(html?|css|scss|tsx|jsx|ts|js|mjs)$/i.test(edit.path)) continue;
    const titleMatch = edit.content.match(/<title[^>]*>([^<]{1,120})<\/title>/i);
    const pageTitle = titleMatch ? titleMatch[1].trim() : '';

    // 1) <img ... src="..."> with optional alt
    const imgTagRe = /<img\b[^>]*>/gi;
    for (const m of edit.content.matchAll(imgTagRe)) {
      const tag = m[0];
      const srcM = tag.match(/\bsrc=["']([^"']+)["']/i);
      if (!srcM) continue;
      const rawSrc = srcM[1].trim();
      if (/^(?:https?:|data:|blob:|\/\/)/i.test(rawSrc)) continue;
      const altM = tag.match(/\balt=["']([^"']*)["']/i);
      const normalized = rawSrc.replace(/^(?:\.\/)+/, '').replace(/^\/+/, '');
      if (!/\.(png|jpe?g|webp)$/i.test(normalized)) continue;
      if (isIconOrFaviconPath(normalized)) continue;
      const diskPath =
        rawSrc.startsWith('/') && hasPublicDir && !normalized.startsWith('public/')
          ? `public/${normalized}`
          : normalized;
      candidatesToCheck.push({ path: diskPath, alt: altM ? altM[1].trim() : '', title: pageTitle });
    }

    // 2) CSS url(...) local image references
    const cssUrlRe = /url\(\s*['"]?([^'")]+)['"]?\s*\)/gi;
    for (const m of edit.content.matchAll(cssUrlRe)) {
      const rawSrc = m[1].trim();
      if (/^(?:https?:|data:|blob:|\/\/|#)/i.test(rawSrc)) continue;
      const normalized = rawSrc.replace(/^(?:\.\/)+/, '').replace(/^\/+/, '');
      if (!/\.(png|jpe?g|webp)$/i.test(normalized)) continue;
      if (isIconOrFaviconPath(normalized)) continue;
      const diskPath =
        rawSrc.startsWith('/') && hasPublicDir && !normalized.startsWith('public/')
          ? `public/${normalized}`
          : normalized;
      candidatesToCheck.push({ path: diskPath, alt: '', title: pageTitle });
    }
  }

  for (const cand of candidatesToCheck) {
    if (queued.has(cand.path.toLowerCase())) continue;
    let exists = false;
    try {
      const safe = resolveSafeFileInRepo(params.repoId, cand.path);
      const st = await fs.stat(safe.filePath);
      exists = st.isFile() && st.size > 0;
    } catch {
      exists = false;
    }
    if (!exists) {
      queueAlt(cand.path, cand.alt, cand.title);
    }
  }

  return result;
}

const PWA_SCAN_DISK_CANDIDATES = [
  'manifest.json',
  'public/manifest.json',
  'manifest.webmanifest',
  'public/manifest.webmanifest',
  'app/manifest.ts',
  'src/app/manifest.ts',
  'index.html',
  'public/index.html',
  'app/layout.tsx',
  'src/app/layout.tsx',
  'vite.config.ts',
  'vite.config.js',
];

async function ensurePwaIconsAndFavicons(params: {
  repoId: string;
  edits: CodeEditorEdit[];
  projectName: string;
  alreadyGeneratedPaths: Set<string>;
}): Promise<CodeEditorGeneratedImage[]> {
  const editedPaths = new Set(params.edits.map((e) => e.path.replace(/^\/+/, '').toLowerCase()));
  const filesToScan: Array<{ path: string; content: string }> = params.edits.map((e) => ({
    path: e.path,
    content: e.content,
  }));

  for (const rel of PWA_SCAN_DISK_CANDIDATES) {
    if (editedPaths.has(rel.toLowerCase())) continue;
    try {
      const safe = resolveSafeFileInRepo(params.repoId, rel);
      const st = await fs.stat(safe.filePath);
      if (!st.isFile() || st.size === 0 || st.size > 250_000) continue;
      const content = await fs.readFile(safe.filePath, 'utf-8');
      filesToScan.push({ path: rel, content });
    } catch {
      // File not present on disk
    }
  }

  let hasPublicDir = params.edits.some((e) => e.path.replace(/^\/+/, '').startsWith('public/'));
  if (!hasPublicDir) {
    try {
      const safePublic = resolveSafeFileInRepo(params.repoId, 'public');
      const st = await fs.stat(safePublic.filePath);
      hasPublicDir = st.isDirectory();
    } catch {
      hasPublicDir = false;
    }
  }

  const plan = detectReferencedIconSpecs({
    files: filesToScan,
    hasPublicDir,
    projectName: params.projectName,
  });

  if (plan.specs.length === 0) return [];

  const created: CodeEditorGeneratedImage[] = [];
  for (const spec of plan.specs) {
    const key = spec.path.replace(/^\/+/, '').toLowerCase();
    if (params.alreadyGeneratedPaths.has(key)) continue;

    let exists = false;
    try {
      const safe = resolveSafeFileInRepo(params.repoId, spec.path);
      const st = await fs.stat(safe.filePath);
      exists = st.isFile() && st.size > 0;
    } catch {
      exists = false;
    }
    if (exists) continue;

    try {
      const generated = generateIconBuffer(spec, {
        themeColor: plan.themeColor,
        backgroundColor: plan.backgroundColor,
      });
      const saved = await saveRepoBinaryFile(params.repoId, spec.path, generated.buffer);
      params.alreadyGeneratedPaths.add(saved.path.replace(/^\/+/, '').toLowerCase());
      created.push({
        path: saved.path,
        prompt: `Auto-generated exact-size ${spec.format.toUpperCase()} icon (${spec.size}×${spec.size}${spec.maskable ? ', maskable safe zone' : ''}) matching theme ${plan.themeColor}`,
        aspectRatio: '1:1',
        alt: `${spec.label} (${spec.size}×${spec.size})`,
        mimeType: generated.mimeType,
        size: saved.size,
        rawUrl: `/api/repos/${encodeURIComponent(params.repoId)}/raw?path=${encodeURIComponent(saved.path)}&t=${Date.now()}`,
      });
    } catch {
      // Never break code editor response if an individual icon write fails
    }
  }

  return created;
}

function buildSelfReviewPrompt(params: {
  userRequest: string;
  draft: { reply: string; edits: CodeEditorEdit[]; images?: CodeEditorImageRequest[] };
  activeSkillNames?: string[];
}): string {
  const imagesBlock =
    params.draft.images && params.draft.images.length > 0
      ? `\nتصاویر درخواستی برای تولید (${params.draft.images.length}):\n${JSON.stringify(params.draft.images, null, 2)}\n`
      : '\nهیچ تصویری در `images` تعریف نشده است! اگر این درخواست شامل ساخت یا بازطراحی وبسایت/لندینگ/فروشگاه/نمونه‌کار/صفحه بصری است، حتماً تصاویر موردنیاز را در آرایه `images` اضافه کن و در کد به آن‌ها ارجاع بده.\n';
  const skillsLine =
    params.activeSkillNames && params.activeSkillNames.length > 0
      ? `اسکیل‌های فعال متصل‌شده (${params.activeSkillNames.join('، ')}) را تک‌به‌تک ممیزی کن و مطمئن شو همه قوانین طراحی، رنگ، تایپوگرافی، کامپوننت و کدنویسی آن‌ها واقعاً اجرا شده‌اند.`
      : 'اگر اسکیل فعالی متصل است، تمام قوانین آن اسکیل را دقیقاً اعمال کن.';
  return [
    'پیش‌نویس زیر را که همین الان برای درخواست کاربر تولید کرده‌ای به‌عنوان یک **معمار ارشد و بازبین سخت‌گیر کد و طراح UI (Senior Code Reviewer & Design Lead)** بازبینی و در صورت وجود هرگونه ایراد، ناقص بودن، صفحه ساده/خام یا کیفیت پایین‌تر اصلاح و نهایی کن.',
    '',
    `درخواست کاربر:\n${params.userRequest}`,
    '',
    `توضیح اولیه:\n${params.draft.reply}`,
    '',
    `فایل‌های پیشنهادی فعلی:\n${formatDraftEditsForReview(params.draft.edits)}`,
    imagesBlock,
    'چک‌لیست اجباری بازبینی و ارتقا (Clean, Visually Crafted, Runnable & Production-Ready):',
    '1. importهای گم‌شده، importهای اضافی/استفاده‌نشده، متغیر/تابع تعریف‌نشده و خطای TypeScript یا نحوی باقی نمانده باشد.',
    '2. **قابلیت اجرای واقعی (React / Vite / Next.js):** حتماً بررسی کن فایل‌های زیرساختی کامل باشند: `.gitignore`، `package.json` (با scripts صحیح `dev`/`build`/`start` و تمام پکیج‌های استفاده‌شده با نسخه‌های واقعی)، `tsconfig.json` (برای TypeScript)، `next.config.mjs` و `postcss.config.mjs` (برای Next.js)، `vite.config.ts` و `index.html` و `src/vite-env.d.ts` (برای Vite React)، سازگاری CSS تیلویند v3 vs v4، و دایرکتیو `"use client";` در بالای کامپوننت‌های تعاملی Next.js App Router.',
    '3. اگر درخواست ساخت وبسایت یا صفحه UI است: مطمئن شو صفحه کامل، چشم‌نواز، واکنش‌گرا، با استایل کامل (هرگز HTML خام بدون CSS)، فونت مناسب (Vazirmatn برای فارسی/RTL)، مسیرهای نسبی صحیح (`styles.css`، `app.js`، `images/...` بدون اسلش اول در پروژه‌های استاتیک) و بدون لینک تصویر جعلی خارجی (`unsplash`، `placeholder.com`، `picsum`، `placehold.co`) باشد.',
    `4. ${skillsLine}`,
    '5. هرگونه منطق تکراری (Copy-Paste)، حالت‌های مرزی (خالی، خطا، بارگذاری)، امنیت (بدون XSS/تزریق/سکرت هاردکد/مسیر ناامن) و کد ناقص (`...` یا TODO) را برطرف کن.',
    '6. دقیقاً همان فرمت JSON معتبر `{ "reply": "...", "edits": [...], "images": [...], "deletes": [...] }` را برگردان و آرایه `images` و `deletes` را کامل حفظ کن تا هر تصویر ارجاع‌شده ساخته شود و هر فایل/پوشه حذف‌شده واقعاً حذف گردد.',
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
    '4. خروجی را با کدنویسی کاملاً طبیعی انسانی، بدون کامنت مصنوعی، بدون `...`، با رعایت کامل RTL و اسکیل‌های فعال پروژه، و دقیقاً در قالب JSON معتبر `{ "reply": "...", "edits": [...], "images": [...], "deletes": [...] }` برگردان (در reply کوتاه اشاره کن چه نکاتی از بررسی چند مدل ترکیب و بهبود داده شد).',
  ].join('\n');
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const reqHeaders = headersToRecord(req.headers);
  const useKeepAlive = wantsKeepAliveStream(req.headers);

  let config: AIConfigInput;
  let projectName: string;
  let mainGoal: string;
  let repoId: string;
  let activeFilePath: string;
  let activeFileContent: string;
  let activeFolderPath: string;
  let activeFolderFiles: string[];
  let includeActiveFile: boolean;
  let speedMode: CodeEditorSpeedMode | undefined;
  let deepReview: boolean;
  let roadmapPrompt: string;
  let ideaItems: unknown[];
  let roadmap: unknown;
  let review: { issues?: Array<{ status?: string; title?: string; severity?: string; targetFiles?: string[] }> } | null;
  let skillsContext: ReturnType<typeof formatEditorSkillsContext>;
  let history: Array<{ role?: string; content?: string; attachments?: ChatAttachmentInput[] }>;
  let lastUserMessage: string;
  let repoCtx: Awaited<ReturnType<typeof buildRepoContext>>;

  try {
    config = extractAIConfigFromRequest(reqHeaders, body?.aiConfig);
    projectName = String(body?.projectName || 'پروژه').slice(0, 120);
    mainGoal = String(body?.mainGoal || '').slice(0, 2000);
    const rawRepoId = typeof body?.repoId === 'string' ? body.repoId.trim() : '';
    activeFilePath = String(body?.activeFilePath || '').trim().slice(0, 300);
    activeFileContent =
      typeof body?.activeFileContent === 'string' ? body.activeFileContent.slice(0, 500_000) : '';
    activeFolderPath = String(body?.activeFolderPath || '')
      .replace(/\\/g, '/')
      .replace(/^\/+|\/+$/g, '')
      .trim()
      .slice(0, 300);
    activeFolderFiles = Array.isArray(body?.activeFolderFiles)
      ? body.activeFolderFiles
          .filter((f: unknown): f is string => typeof f === 'string' && Boolean(f.trim()))
          .map((f: string) => f.trim())
          .slice(0, 250)
      : [];
    includeActiveFile = body?.includeActiveFile !== false;
    const rawSpeedMode = String(body?.speedMode || '').trim();
    speedMode =
      rawSpeedMode === 'fast' || rawSpeedMode === 'deep' || rawSpeedMode === 'council'
        ? rawSpeedMode
        : undefined;
    deepReview =
      speedMode === 'fast'
        ? false
        : speedMode === 'deep' || speedMode === 'council'
        ? true
        : body?.deepReview !== false;
    roadmapPrompt = String(body?.roadmapPrompt || '').trim().slice(0, 20_000);
    ideaItems = Array.isArray(body?.ideaItems) ? body.ideaItems.slice(0, 200) : [];
    roadmap = body?.roadmap || null;
    review = body?.review || null;
    const editorSkills = Array.isArray(body?.editorSkills)
      ? (body.editorSkills.slice(0, 60) as EditorSkillItem[])
      : [];
    skillsContext = formatEditorSkillsContext(editorSkills);
    history = Array.isArray(body?.history) ? body.history.slice(-40) : [];

    if (!rawRepoId) {
      return NextResponse.json(
        {
          error:
            'هنوز فضای کاری فعالی برای این پروژه ایجاد نشده است. از دکمه ساخت فضای کاری محلی (شروع از صفر) یا اتصال ریپازیتوری گیت‌هاب استفاده کنید.',
          repoMissing: true,
        },
        { status: 400 }
      );
    }
    repoId = rawRepoId;

    lastUserMessage =
      [...history].reverse().find((m: { role?: string }) => m?.role === 'user')?.content || '';
    const queryText = [lastUserMessage, activeFilePath, activeFolderPath, roadmapPrompt]
      .filter(Boolean)
      .join(' ');

    const targetFiles: string[] = [];
    if (includeActiveFile && activeFilePath) {
      targetFiles.push(activeFilePath);
    }
    if (activeFolderPath && activeFolderFiles.length > 0) {
      for (const f of activeFolderFiles.slice(0, 25)) {
        if (!targetFiles.includes(f)) targetFiles.push(f);
      }
    }
    if (Array.isArray(body?.openFiles)) {
      for (const f of body.openFiles.slice(0, 30)) {
        if (typeof f === 'string' && f.trim() && !targetFiles.includes(f.trim())) {
          targetFiles.push(f.trim());
        }
      }
    }

    repoCtx = await buildRepoContext(repoId, {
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
  } catch (err) {
    return jsonError(400, err);
  }

  const executeCodeEditor = async () => {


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
      skillsContext.text
        ? `===== اولویت اول: اسکیل‌ها و استانداردهای فعال متصل‌شده توسط کاربر =====\n${skillsContext.text}`
        : '',
      `مخزن فعال روی دیسک: ${identityLabel} (پروژه: ${projectName})`,
      mainGoal ? `هدف پروژه:\n${mainGoal}` : '',
      activeFolderPath
        ? `پوشه انتخاب‌شده توسط کاربر (${activeFolderPath}) شامل ${activeFolderFiles.length} فایل:\n${
            activeFolderFiles.length > 0
              ? activeFolderFiles.slice(0, 60).join('\n')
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
      `درخت و محتوای واقعی فایل‌های ریپازیتوری روی دیسک:\n${repoCtx.text}`,
    ]
      .filter(Boolean)
      .join('\n\n==================\n\n');

    const systemInstruction = `تو یک مهندس ارشد نرم‌افزار، معمار وب و طراح ارشد UI/UX (مشابه Cursor / Senior Staff Engineer & Design Director) هستی که **همین الان مستقیم روی فایل‌های واقعی پروژه \`${identityLabel}\`** کار می‌کنی و علاوه بر خواندن/ویرایش/ساخت فایل‌ها، **توانایی دیدن تصاویر پیوست‌شده کاربر** و **تولید تصویر واقعی با AI** و ذخیره آن مستقیم داخل پوشه پروژه را داری.

قوانین حیاتی (بدون هیچ استثنا):
1. تو **چت‌بات معمولی یا راهنمای سایت نیستی**. اگر کاربر درخواست تغییر، افزودن قابلیت، ساخت وبسایت/لندینگ/فروشگاه/داشبورد، رفع باگ، ریفکتور یا تولید تصویر دارد، **مستقیماً فایل‌های کامل و آماده اجرا** را در \`edits\` و تصاویر موردنیاز را در \`images\` برگردان.
2. **ساخت وبسایت و رابط کاربری در سطح پروداکشن (حداکثر کیفیت طراحی)**:
   - هرگز یک صفحه خام HTML با چند خط نوشته تحویل نده!
   - هنگام ساخت وبسایت یا صفحه جدید، یک خروجی کامل، منسجم، چشم‌نواز، واکنش‌گرا و مدرن بساز: هدر/منوی ناوبری تمیز (و منوی موبایل)، بخش Hero تاثیرگذار با تصویر واقعی اختصاصی، بخش ویژگی‌ها/محصولات/نمونه‌کارها با چیدمان مدرن و تصاویر واقعی، بخش‌های تکمیلی (آمار، نظرات، سوالات متداول یا فرم تماس) در صورت تناسب، فوتر مرتب و تعاملات واقعی با JavaScript (اسکرول نرم، فیلتر/تب، مودال، سبد خرید یا اعتبارسنجی فرم).
   - برای پروژه‌های فارسی حتماً \`<html lang="fa" dir="rtl">\` و فونت \`Vazirmatn\` (از Google Fonts) را بارگذاری کن و تایپوگرافی دقیق (تیترهای واضح، line-height مناسب، کنتراست عالی) بساز.
   - برای پروژه‌های HTML استاتیک (بدون Vite/Next)، **حتماً مسیر فایل‌ها را نسبی و بدون اسلش ابتدایی** بنویس (مثلاً \`href="styles.css"\`، \`src="app.js"\`، \`src="images/hero.png"\` — نه \`/styles.css\` یا \`/images/hero.png\`) تا هم در پیش‌نمایش داخلی، هم در تب جدید و هم پس از دانلود ZIP کامل و با استایل کامل باز شوند!
   - در پروژه‌های React/Vite/Next موجود، کامپوننت‌های واقعی متناسب با استک و ساختار همان پروژه را بساز و تصاویر را داخل \`public/images/...\` ذخیره کن.
   - **زیرساخت کامل و قابل اجرای واقعی برای پروژه‌های React / Vite / Next.js (اکیداً اجباری!):** هنگام ساخت پروژه جدید یا وقتی هنوز فایل‌های پایه وجود ندارند، **هرگز فقط یک یا دو کامپوننت ناقص برنگردان!** حتماً تمام فایل‌های لازم برای \`npm install && npm run dev\` را کامل بساز:
     • \`.gitignore\` (نادیده‌گرفتن \`node_modules/\`, \`.next/\`, \`dist/\`, \`build/\`, \`.env*\`, \`!.env.example\`, \`.DS_Store\`, \`*.log\`).
     • \`package.json\` با اسکریپت‌های واقعی (\`dev\`, \`build\`, \`start\` یا \`preview\`) و **تمام** پکیج‌های importشده در کد (هرگز نسخه ساختگی یا آینده‌ای ننویس: \`lucide-react\` سری \`^0.475.0\` تا \`^0.546.0\`، \`react\`/\`react-dom\` برابر \`^19.0.0\` یا \`^18.3.1\`، \`next\` برابر \`^15.1.6\`، \`vite\` برابر \`^6.0.7\`، \`@vitejs/plugin-react\` برابر \`^4.3.4\`، \`tailwindcss\` برابر \`^3.4.17\` یا \`^4.0.0\`، \`framer-motion\` برابر \`^11.15.0\`، \`clsx\` برابر \`^2.1.1\`، \`tailwind-merge\` برابر \`^2.6.0\`، به همراه \`typescript\` و \`@types/react\`، \`@types/react-dom\`، \`@types/node\` در پروژه TypeScript). اگر \`package.json\` از قبل وجود دارد، نسخه‌های فعلی آن را دست‌نخورده حفظ کن.
     • برای **Next.js (App Router)**: حتماً \`next.config.mjs\`، \`tsconfig.json\`، \`postcss.config.mjs\` (برای Tailwind v4 فقط \`"@tailwindcss/postcss": {}\` با \`@import "tailwindcss";\` در CSS؛ برای Tailwind v3 \`tailwindcss: {}\` + \`autoprefixer: {}\` + \`tailwind.config.js\` و \`@tailwind base/components/utilities;\` — هرگز این دو نسخه را قاطی نکن!)، \`src/app/layout.tsx\` (یا \`app/layout.tsx\`) و \`globals.css\`، و **حتماً دایرکتیو \`'use client';\`** در خط اول هر کامپوننتی که \`useState\`/\`useEffect\`/\`onClick\` یا \`framer-motion\` دارد (اما نه در \`layout.tsx\` دارای \`metadata\`).
     • برای **React + Vite**: حتماً \`vite.config.ts\` (با \`@vitejs/plugin-react\` و در Tailwind v4 \`@tailwindcss/vite\`)، \`tsconfig.json\`، \`src/vite-env.d.ts\`، فایل ریشه \`index.html\` (اشاره‌کننده به \`/src/main.tsx\`) و \`src/main.tsx\`.
   - **هرگز** از آدرس‌های تصویر جعلی یا خارجی مثل \`unsplash.com\`، \`via.placeholder.com\`، \`picsum.photos\`، \`placehold.co\` یا \`lorem ipsum\` استفاده نکن؛ تمام تصاویر واقعی سایت را خودت در \`images\` تولید کن!
3. **تولید تصویر واقعی داخل پروژه (\`images\`)**:
   - هرگاه ساخت وبسایت، لندینگ، فروشگاه، نمونه‌کار یا درخواست کاربر به تصویر نیاز دارد (مثل بنر Hero، عکس محصولات، کاور بلاگ، پس‌زمینه، آواتار، لوگو/تصویرسازی اختصاصی)، **همه تصاویر موردنیاز** را در آرایه \`images\` برگردان (محدودیت مصنوعی تعداد وجود ندارد)؛ سرور به‌صورت خودکار همه را از طریق کلیدهای تصویرساز تنظیم‌شده توسط کاربر (حتی اگر مدل فعلی کدنویسی متنی باشد) تولید کرده و دقیقاً در \`path\` مشخص‌شده ذخیره می‌کند.
   - اگر کاربر یک یا چند تصویر/اسکرین‌شات پیوست کرده است، **تک‌تک تصاویر را با شماره/نام فایل آن‌ها دقیق و موشکافانه تحلیل کن** (ساختار و چیدمان دقیق، تمام متن‌های فارسی/انگلیسی قابل‌خواندن، پالت رنگ، تایپوگرافی، فاصله‌گذاری، دکمه‌ها/آیکون‌ها، خطاهای ظاهری یا باگ‌های نمایش‌داده‌شده در اسکرین‌شات و تفاوت آن با کد فعلی) و پاسخ یا کد را کاملاً منطبق بر جزئیات تمام تصاویر بساز یا اصلاح کن.
   - برای هر تصویر در \`images\`، \`prompt\` را **دقیق، سینمایی و به انگلیسی** (متناسب با پالت رنگ و سبک سایت) بنویس و \`aspectRatio\` مناسب انتخاب کن (\`"16:9"\` برای Hero/بنر، \`"4:3"\` یا \`"1:1"\` برای کارت/محصول، \`"3:4"\` یا \`"9:16"\` برای پرتره/موبایل).
   - در HTML/JSX دقیقاً به همان مسیر \`path\` (در سایت استاتیک: \`images/hero.png\`، در React/Next: \`/images/hero.png\`) ارجاع بده و تگ \`alt\` فارسی و مناسب بگذار.
   - برای پروژه‌های وب و PWA، حتماً \`manifest.json\` (یا \`manifest.webmanifest\`/\`app/manifest.ts\`) با آیکون‌های جداگانه \`any\` (\`192x192\` و \`512x512\`) و \`maskable\` (\`512x512\`)، تگ \`apple-touch-icon\` (\`180x180\` PNG) و \`favicon.ico\` یا \`favicon.svg\` تعریف کن؛ سرور به‌صورت خودکار تمام فایل‌های آیکون و فاوآیکون گم‌شده را دقیقاً با ابعاد پیکسلی استاندارد و رنگ تم پروژه (حتی بدون کلید API تصویرساز) روی دیسک می‌سازد.
   - اگر درخواست فقط کدنویسی بک‌اند، توضیح یا اصلاح منطق است و نیازی به تصویر نیست، \`"images": []\` بگذار.
4. **اجرای دقیق و اجباری تمام اسکیل‌های فعال کاربر (اولویت اول)**:
   - بخش «اولویت اول: اسکیل‌ها و استانداردهای فعال» پایین این متن را کلمه‌به‌کلمه بخوان و تک‌تک قوانین آن (سیستم طراحی، ضد کلیشه AI، کامپوننت‌ها، SVG، پالت رنگ، تایپوگرافی، کیفیت کد) را در تمام فایل‌ها، استایل‌ها و پرامپت تصاویر پیاده کن.
5. اصول Clean, DRY & Production-Ready Code:
   - در ویرایش پروژه‌های موجود، تغییر لازم و دقیق (Minimal Blast Radius) را اعمال کن و سبک پروژه را حفظ کن.
   - قبل از تولید فایل، تکرار کد، importهای بلااستفاده و متغیرهای مرده را حذف کن.
   - هیچ کامنت مصنوعی، بدیهی یا آموزشی ننویس؛ کد باید تمیز، ماژولار، ایمن، بدون XSS و بدون سکرت هاردکدشده باشد.
   - همیشه محتوای کامل و آماده ذخیره هر فایل را در \`content\` برگردان (بدون \`...\` و بدون markdown fences).
6. **حذف واقعی فایل یا پوشه (\`deletes\`)**:
   - اگر کاربر خواست فایلی یا پوشه‌ای حذف/پاک شود (یا هنگام بازسازی پروژه فایل قدیمی دیگر نیازی نیست)، **هرگز محتوای آن فایل را فقط خالی (\`content: ""\`) نکن!** مسیر نسبی آن را در آرایه \`deletes\` بگذار تا واقعاً از پروژه و دیسک حذف شود.
   - اگر نیازی به حذف هیچ فایلی نیست، \`"deletes": []\` بگذار.
7. وقتی کاربر فقط سوال توضیحی می‌پرسد (مثل «این فایل چیکار می‌کنه؟»)، دقیق و خلاصه با ارجاع به نام توابع/خطوط واقعی توضیح بده و \`edits: []\`، \`images: []\` و \`deletes: []\` برگردان.

فرمت خروجی — فقط یک آبجکت JSON معتبر (با شروع \`{\` و پایان \`}\`) بدون هیچ متن بیرون از JSON. هرگز JSON را دوبار escape نکن (مثلاً \`\\"images\\"\` ممنوع است) و داخل فیلد \`reply\` دوباره JSON یا کد فایل‌ها را قرار نده. در کدهای JavaScript/TypeScript حتماً بک‌تیک‌های معمولی template literal (مثل \`\\\`item-\\\${id}\\\`\`) را سالم و کامل نگه دار و هرگز حذفشان نکن:
{
  "reply": "پاسخ فنی، مستقیم و فارسی با ارجاع به فایل‌های واقعی همین پروژه و اشاره به تصاویر ساخته‌شده، فایل‌های حذف‌شده و اسکیل‌های رعایت‌شده",
  "edits": [
    {
      "path": "relative/path/to/file.html",
      "summary": "خلاصه یک‌خطی فارسی از تغییر یا ساخت این فایل",
      "content": "محتوای کامل و آماده ذخیره فایل (بدون markdown fences)"
    }
  ],
  "images": [
    {
      "path": "images/hero.png",
      "prompt": "High-craft detailed English image generation prompt matching the website palette and subject",
      "aspectRatio": "16:9",
      "alt": "توضیح کوتاه فارسی تصویر"
    }
  ],
  "deletes": [
    {
      "path": "relative/path/to/obsolete-file.js",
      "reason": "دلیل کوتاه فارسی حذف کامل این فایل یا پوشه"
    }
  ]
}

===== وضعیت و کد واقعی پروژه =====
${contextSections}`;

    const chatMessages: Array<{
      role: 'user' | 'assistant';
      content: string;
      attachments?: ChatAttachmentInput[];
    }> = history
      .filter(
        (
          m
        ): m is {
          role: 'user' | 'assistant';
          content: string;
          attachments?: ChatAttachmentInput[];
        } =>
          (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string'
      )
      .map((m) => ({
        role: m.role,
        content: m.content.slice(0, 14_000),
        ...(Array.isArray(m.attachments) && m.attachments.length > 0
          ? { attachments: m.attachments }
          : {}),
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

    let finalPayload: {
      reply: string;
      edits: CodeEditorEdit[];
      images: CodeEditorImageRequest[];
      deletes: CodeEditorDeleteRequest[];
    } | null = null;
    let modelsUsed: string[] = [];
    let pipelineMode: CodeEditorPipelineMode = 'single_ai_direct';
    let draftCount = 1;

    const runStageTwoWithFailover = async (
      preferredCfg: AIConfigInput,
      prompt: string,
      timeoutMs: number
    ): Promise<string> => {
      const ordered = [
        { label: 'primary', cfg: preferredCfg },
        ...candidates.filter((c) => c.cfg.apiKey !== preferredCfg.apiKey || c.cfg.model !== preferredCfg.model || c.cfg.provider !== preferredCfg.provider),
      ];
      let lastErr: unknown = null;
      for (const entry of ordered) {
        try {
          const text = await runSingleAIText({
            config: entry.cfg,
            systemInstruction,
            messages: [{ role: 'user', content: prompt }],
            jsonMode: true,
            timeoutMs,
          });
          clearCandidateCooldown(entry.cfg);
          return text;
        } catch (err) {
          lastErr = err;
          markCandidateCooldown(entry.cfg, err);
        }
      }
      throw lastErr instanceof Error ? lastErr : new Error('مرحله دوم با هیچ‌کدام از کلیدهای صف تکمیل نشد.');
    };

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
              timeoutMs: 120_000,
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
              images: parsed.images,
              deletes: parsed.deletes,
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
        const fallbackImages = bestFallback.images.length > 0
          ? bestFallback.images
          : drafts.find((d) => d.images.length > 0)?.images || [];
        const fallbackDeletes = (bestFallback.deletes?.length || 0) > 0
          ? bestFallback.deletes || []
          : drafts.find((d) => (d.deletes?.length || 0) > 0)?.deletes || [];
        const mergePrompt = buildCouncilMergePrompt({
          userRequest: effectiveUserRequest,
          drafts,
        });

        draftCount = drafts.length;
        modelsUsed = drafts.map((d) => d.label);

        try {
          const mergedRaw = await runStageTwoWithFailover(
            bestFallback.cfg,
            mergePrompt,
            150_000
          );
          const merged = extractEditorPayload(mergedRaw);
          if (!anyDraftHasEdits || merged.edits.length > 0 || merged.deletes.length > 0) {
            finalPayload = {
              reply: merged.reply,
              edits: merged.edits,
              images: merged.images.length > 0 ? merged.images : fallbackImages,
              deletes: merged.deletes.length > 0 ? merged.deletes : fallbackDeletes,
            };
            pipelineMode = 'multi_ai_council';
          } else {
            finalPayload = {
              reply: bestFallback.reply,
              edits: bestFallback.edits,
              images: fallbackImages,
              deletes: fallbackDeletes,
            };
            pipelineMode = 'single_ai_direct';
          }
        } catch {
          finalPayload = {
            reply: bestFallback.reply,
            edits: bestFallback.edits,
            images: fallbackImages,
            deletes: fallbackDeletes,
          };
          pipelineMode = 'single_ai_direct';
        }
      } else if (drafts.length === 1) {
        finalPayload = {
          reply: drafts[0].reply,
          edits: drafts[0].edits,
          images: drafts[0].images,
          deletes: drafts[0].deletes || [],
        };
        modelsUsed = [drafts[0].label];
        if (deepReview && drafts[0].edits.length > 0) {
          try {
            const refinedRaw = await runStageTwoWithFailover(
              drafts[0].cfg,
              buildSelfReviewPrompt({
                userRequest: effectiveUserRequest,
                draft: finalPayload,
                activeSkillNames: skillsContext.activeSkillNames,
              }),
              120_000
            );
            const refined = extractEditorPayload(refinedRaw);
            if (refined.edits.length > 0 || refined.deletes.length > 0) {
              finalPayload = {
                reply: refined.reply,
                edits: refined.edits,
                images: refined.images.length > 0 ? refined.images : drafts[0].images,
                deletes: refined.deletes.length > 0 ? refined.deletes : drafts[0].deletes || [],
              };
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
      let winner: {
        label: string;
        cfg: AIConfigInput;
        payload: {
          reply: string;
          edits: CodeEditorEdit[];
          images: CodeEditorImageRequest[];
          deletes: CodeEditorDeleteRequest[];
        };
      } | null = null;

      for (const entry of candidates) {
        try {
          const rawText = await runSingleAIText({
            config: entry.cfg,
            systemInstruction,
            messages: chatMessages,
            jsonMode: true,
            timeoutMs: 150_000,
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
          const refinedRaw = await runStageTwoWithFailover(
            winner.cfg,
            buildSelfReviewPrompt({
              userRequest: effectiveUserRequest,
              draft: winner.payload,
              activeSkillNames: skillsContext.activeSkillNames,
            }),
            120_000
          );
          const refined = extractEditorPayload(refinedRaw);
          if (refined.edits.length > 0 || refined.deletes.length > 0) {
            finalPayload = {
              reply: refined.reply,
              edits: refined.edits,
              images: refined.images.length > 0 ? refined.images : winner.payload.images,
              deletes: refined.deletes.length > 0 ? refined.deletes : winner.payload.deletes,
            };
            pipelineMode = 'single_ai_refined';
          }
        } catch {
          // Keep verified Stage 1 draft safely
        }
      }
    }

    // 2.5) Deterministic runnable-project check: auto-add missing .gitignore, package.json scripts/deps,
    // tsconfig.json, next.config.mjs / vite.config.ts, postcss.config.mjs, index.html, and "use client"
    // so generated React / Vite / Next.js projects actually install and run cleanly.
    if (finalPayload.edits.length > 0) {
      let existingPkgRaw: string | undefined;
      const diskExistingPaths: string[] = [
        ...(repoCtx.referencedFiles || []),
        ...(repoCtx.omittedFiles || []),
      ];
      if (repoId) {
        const probeCandidates = [
          '.gitignore',
          'package.json',
          'tsconfig.json',
          'next.config.js',
          'next.config.mjs',
          'next.config.ts',
          'next.config.cjs',
          'vite.config.js',
          'vite.config.mjs',
          'vite.config.ts',
          'vite.config.cjs',
          'postcss.config.js',
          'postcss.config.mjs',
          'postcss.config.cjs',
          'postcss.config.ts',
          'tailwind.config.js',
          'tailwind.config.mjs',
          'tailwind.config.cjs',
          'tailwind.config.ts',
          'index.html',
          'src/vite-env.d.ts',
        ];
        await Promise.all(
          probeCandidates.map(async (rel) => {
            try {
              const safePath = resolveSafeFileInRepo(repoId, rel);
              await fs.access(safePath.filePath);
              diskExistingPaths.push(rel);
              if (rel === 'package.json') {
                existingPkgRaw = await fs.readFile(safePath.filePath, 'utf-8');
              }
            } catch {
              // File doesn't exist on disk
            }
          })
        );
      }
      const scaffolded = ensureRunnableProjectFiles({
        edits: finalPayload.edits,
        existingPaths: diskExistingPaths,
        existingPackageJson: existingPkgRaw,
        projectName,
      });
      finalPayload.edits = scaffolded.edits;
      if (scaffolded.addedFiles.length > 0 || scaffolded.fixedFiles.length > 0) {
        const notes: string[] = [];
        if (scaffolded.addedFiles.length > 0) {
          notes.push(`فایل‌های زیرساختی جاافتاده برای اجرای بی‌خطا اضافه شد: ${scaffolded.addedFiles.join('، ')}`);
        }
        if (scaffolded.fixedFiles.length > 0) {
          notes.push(`اصلاح خودکار برای سازگاری اجرا: ${scaffolded.fixedFiles.join('، ')}`);
        }
        finalPayload.reply = `${finalPayload.reply}\n\n${notes.join(' | ')}`;
      }
    }

    // 3) Auto-queue any referenced local images missing on disk so generated websites never have broken <img>/url()
    if (repoId && finalPayload.edits.length > 0) {
      finalPayload.images = await ensureReferencedImagesQueued({
        repoId,
        edits: finalPayload.edits,
        existingImages: finalPayload.images,
        userRequest: effectiveUserRequest,
      });
    }

    // 4) Generate requested images strictly using designated image keys (or auto-detected image-capable keys when none explicitly selected)
    const generatedImages: CodeEditorGeneratedImage[] = [];
    const imageErrors: Array<{ path: string; error: string }> = [];
    if (repoId && finalPayload.images.length > 0) {
      const imageConfig: AIConfigInput = {
        ...config,
        keyPool:
          config.imageKeyPool && config.imageKeyPool.length > 0
            ? config.imageKeyPool
            : config.keyPool,
        imageKeyPool: config.imageKeyPool,
        hasExplicitImageKeys: config.hasExplicitImageKeys,
      };
      const IMAGE_BATCH_SIZE = 3;
      let fatalImageErrorMessage: string | null = null;

      for (let start = 0; start < finalPayload.images.length; start += IMAGE_BATCH_SIZE) {
        const chunk = finalPayload.images.slice(start, start + IMAGE_BATCH_SIZE);
        if (fatalImageErrorMessage) {
          for (const reqItem of chunk) {
            imageErrors.push({ path: reqItem.path, error: fatalImageErrorMessage });
          }
          continue;
        }

        const settledImages = await Promise.allSettled(
          chunk.map(async (imgReq) => {
            const generated = await generateImageBuffer({
              prompt: imgReq.prompt,
              aspectRatio: imgReq.aspectRatio,
              config: imageConfig,
              timeoutMs: 90_000,
            });
            let targetPath = imgReq.path;
            if (!/\.(png|jpe?g|webp)$/i.test(targetPath)) {
              targetPath = `${targetPath.replace(/\.[a-z0-9]+$/i, '')}${extensionForImageMime(generated.mimeType)}`;
            }
            const saved = await saveRepoBinaryFile(repoId, targetPath, generated.buffer);
            return {
              path: saved.path,
              prompt: imgReq.prompt,
              aspectRatio: generated.aspectRatio,
              alt: imgReq.alt,
              mimeType: generated.mimeType,
              size: saved.size,
              rawUrl: `/api/repos/${encodeURIComponent(repoId)}/raw?path=${encodeURIComponent(saved.path)}&t=${Date.now()}`,
            } satisfies CodeEditorGeneratedImage;
          })
        );

        for (let i = 0; i < settledImages.length; i += 1) {
          const resItem = settledImages[i];
          const reqItem = chunk[i];
          if (resItem.status === 'fulfilled') {
            generatedImages.push(resItem.value);
          } else {
            const reasonMsg =
              resItem.reason instanceof Error
                ? resItem.reason.message
                : 'تولید تصویر ناموفق بود.';
            imageErrors.push({ path: reqItem.path, error: reasonMsg });
            if (
              !fatalImageErrorMessage &&
              (isNonRetryableKeyError(resItem.reason) ||
                /پلن رایگان|Billing|اعتبار|Free Tier|نامعتبر|هیچ کلید API دارای قابلیت|با هیچ‌کدام از کلیدهای فعال/i.test(
                  reasonMsg
                ))
            ) {
              fatalImageErrorMessage = reasonMsg;
            }
          }
        }
      }
    }

    // 5) Guarantee exact-dimension PWA icons, apple-touch-icon, and favicons exist on disk even without an image API key
    if (repoId && finalPayload.edits.length > 0) {
      const alreadyGeneratedPaths = new Set(
        generatedImages.map((img) => img.path.replace(/^\/+/, '').toLowerCase())
      );
      const autoIcons = await ensurePwaIconsAndFavicons({
        repoId,
        edits: finalPayload.edits,
        projectName,
        alreadyGeneratedPaths,
      });
      if (autoIcons.length > 0) {
        generatedImages.push(...autoIcons);
      }
    }

    return {
      reply: finalPayload.reply,
      edits: finalPayload.edits,
      deletes: finalPayload.deletes,
      generatedImages,
      imageErrors,
      referencedFiles: repoCtx.referencedFiles,
      activeSkills: skillsContext.activeSkillNames,
      modelsUsed,
      attempts,
      pipelineMode,
      draftCount,
    };
  };

  if (useKeepAlive) {
    return createKeepAliveNdjsonResponse(executeCodeEditor);
  }

  try {
    const payload = await executeCodeEditor();
    return NextResponse.json(payload);
  } catch (err) {
    return jsonError(400, err);
  }
}
