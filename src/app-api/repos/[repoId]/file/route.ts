import fs from 'node:fs/promises';
import path from 'node:path';
import { NextRequest, NextResponse } from '@/lib/server/nextServerShim';
import { readRepoFile, RepoNotFoundOnDiskError, resolveSafeFileInRepo } from '@/lib/server/gitService';
import { buildHexPreview, classifyFile, isSensitiveRepoFile } from '@/lib/server/fileTypes';
import { saveRepoFile } from '@/lib/server/repoEditorService';
import { jsonError } from '@/lib/server/http';

export const runtime = 'nodejs';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ repoId: string }> }
) {
  const params = await context.params;
  const repoId = String(params.repoId);

  try {
    const relPath = String(req.nextUrl.searchParams.get('path') || '').trim();
    const allowBinary = req.nextUrl.searchParams.get('allowBinary') === '1';
    if (!relPath) {
      return NextResponse.json({ error: 'مسیر فایل مشخص نشده است.' }, { status: 400 });
    }
    if (allowBinary && isSensitiveRepoFile(relPath)) {
      return NextResponse.json({ error: 'دسترسی به این فایل حساس مجاز نیست.' }, { status: 403 });
    }

    if (allowBinary) {
      const { repoDir, filePath, normalizedRel } = resolveSafeFileInRepo(repoId, relPath);
      const realRepo = await fs.realpath(repoDir);
      const realFile = await fs.realpath(filePath);
      if (!realFile.startsWith(realRepo + path.sep)) {
        return NextResponse.json({ error: 'مسیر فایل خارج از محدوده مخزن است.' }, { status: 403 });
      }
      const realRel = path.relative(realRepo, realFile).replace(/\\/g, '/');
      if (isSensitiveRepoFile(realRel)) {
        return NextResponse.json({ error: 'دسترسی به این فایل حساس مجاز نیست.' }, { status: 403 });
      }
      const st = await fs.stat(realFile);
      if (!st.isFile()) {
        return NextResponse.json({ error: 'مسیر انتخاب‌شده یک فایل نیست.' }, { status: 400 });
      }
      const info = classifyFile(normalizedRel);
      const rawUrl = `/api/repos/${encodeURIComponent(repoId)}/raw?path=${encodeURIComponent(normalizedRel)}`;
      const downloadUrl = `${rawUrl}&download=1`;

      if (info.kind === 'image' || info.kind === 'pdf' || info.kind === 'audio' || info.kind === 'video') {
        return NextResponse.json({
          file: {
            path: normalizedRel,
            content: '',
            truncated: false,
            size: st.size,
            kind: info.kind,
            mimeType: info.mimeType,
            ext: info.ext,
            rawUrl,
            downloadUrl,
          },
        });
      }

      const maxBytes = 800_000;
      const readLen = Math.min(st.size, maxBytes);
      const handle = await fs.open(realFile, 'r');
      try {
        const buffer = Buffer.alloc(readLen);
        await handle.read(buffer, 0, readLen, 0);
        const hasNullByte = buffer.subarray(0, 8192).includes(0);
        if (info.kind === 'binary' || hasNullByte) {
          return NextResponse.json({
            file: {
              path: normalizedRel,
              content: '',
              truncated: st.size > 2048,
              size: st.size,
              kind: 'binary',
              mimeType: info.mimeType,
              ext: info.ext,
              rawUrl,
              downloadUrl,
              hexPreview: buildHexPreview(buffer, 2048),
            },
          });
        }
        return NextResponse.json({
          file: {
            path: normalizedRel,
            content: buffer.toString('utf-8'),
            truncated: st.size > maxBytes,
            size: st.size,
            kind: info.kind === 'svg' ? 'svg' : 'text',
            mimeType: info.mimeType,
            ext: info.ext,
            rawUrl,
            downloadUrl,
          },
        });
      } finally {
        await handle.close();
      }
    }

    const file = await readRepoFile(repoId, relPath, 250_000);
    return NextResponse.json({ file });
  } catch (err) {
    if (err instanceof RepoNotFoundOnDiskError) {
      return NextResponse.json(
        { error: err.message, code: err.code, needsReclone: true },
        { status: 404 }
      );
    }
    return jsonError(400, err);
  }
}

export async function PUT(
  req: NextRequest,
  context: { params: Promise<{ repoId: string }> }
) {
  const params = await context.params;
  const body = await req.json().catch(() => ({}));

  try {
    const relPath = String(body?.path || '').trim();
    if (!relPath) {
      return NextResponse.json({ error: 'مسیر فایل مشخص نشده است.' }, { status: 400 });
    }
    if (typeof body?.content !== 'string') {
      return NextResponse.json({ error: 'محتوای فایل باید متن باشد.' }, { status: 400 });
    }
    const saved = await saveRepoFile(String(params.repoId), relPath, body.content);
    return NextResponse.json({ saved });
  } catch (err) {
    return jsonError(400, err);
  }
}

