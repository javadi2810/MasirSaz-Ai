import fs from 'node:fs/promises';
import path from 'node:path';
import { NextRequest, NextResponse } from '@/lib/server/nextServerShim';
import { resolveSafeFileInRepo } from '@/lib/server/gitService';
import { classifyFile, isSensitiveRepoFile } from '@/lib/server/fileTypes';
import { jsonError } from '@/lib/server/http';

export const runtime = 'nodejs';

const MAX_RAW_BYTES = 25 * 1024 * 1024;

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ repoId: string }> }
) {
  const params = await context.params;
  try {
    const relPath = String(req.nextUrl.searchParams.get('path') || '').trim();
    const forceDownload = req.nextUrl.searchParams.get('download') === '1';
    if (!relPath) {
      return NextResponse.json({ error: 'مسیر فایل مشخص نشده است.' }, { status: 400 });
    }
    if (isSensitiveRepoFile(relPath)) {
      return NextResponse.json({ error: 'دسترسی به این فایل مجاز نیست.' }, { status: 403 });
    }

    const { repoDir, filePath, normalizedRel } = resolveSafeFileInRepo(String(params.repoId), relPath);
    const realRepo = await fs.realpath(repoDir);
    const realFile = await fs.realpath(filePath);
    if (!realFile.startsWith(realRepo + path.sep)) {
      return NextResponse.json({ error: 'مسیر فایل خارج از محدوده مخزن است.' }, { status: 403 });
    }

    const st = await fs.stat(realFile);
    if (!st.isFile()) {
      return NextResponse.json({ error: 'مسیر انتخاب‌شده فایل نیست.' }, { status: 404 });
    }
    if (st.size > MAX_RAW_BYTES) {
      return NextResponse.json({ error: 'حجم فایل بیش از سقف نمایش (۲۵ مگابایت) است.' }, { status: 413 });
    }

    const data = await fs.readFile(realFile);
    const info = classifyFile(normalizedRel);
    const filename = path.basename(normalizedRel).replace(/["\r\n]/g, '_');

    const headers = new Headers();
    headers.set('Content-Type', info.mimeType);
    headers.set('X-Content-Type-Options', 'nosniff');
    headers.set('Cache-Control', 'no-store');

    const canInline =
      !forceDownload &&
      (info.kind === 'image' ||
        info.kind === 'svg' ||
        info.kind === 'audio' ||
        info.kind === 'video' ||
        info.kind === 'pdf');

    if (canInline) {
      headers.set('Content-Disposition', `inline; filename="${filename}"`);
      if (info.kind === 'svg' || info.kind === 'pdf') {
        headers.set('Content-Security-Policy', "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:");
      }
    } else {
      headers.set('Content-Disposition', `attachment; filename="${filename}"`);
    }

    return new NextResponse(new Uint8Array(data), { status: 200, headers });
  } catch (err) {
    return jsonError(400, err);
  }
}
