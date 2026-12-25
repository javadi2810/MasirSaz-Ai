import path from 'node:path';
import { NextRequest, NextResponse } from '@/lib/server/nextServerShim';
import { getCommitFileContent } from '@/lib/server/repoEditorService';
import { jsonError } from '@/lib/server/http';

export const runtime = 'nodejs';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ repoId: string }> }
) {
  const params = await context.params;

  try {
    const hash = String(req.nextUrl.searchParams.get('hash') || '').trim();
    const relPath = String(req.nextUrl.searchParams.get('path') || '').trim();
    const download = req.nextUrl.searchParams.get('download') === '1';

    if (!hash || !relPath) {
      return NextResponse.json({ error: 'شناسه کامیت و مسیر فایل الزامی است.' }, { status: 400 });
    }

    const file = await getCommitFileContent(String(params.repoId), hash, relPath);
    if (download) {
      const baseName = path.basename(file.path).replace(/[^a-zA-Z0-9._-]/g, '_') || 'file.txt';
      const downloadName = `${file.hash.slice(0, 7)}_${baseName}`;
      return new NextResponse(new Uint8Array(file.content), {
        status: 200,
        headers: {
          'Content-Type': file.isBinary ? 'application/octet-stream' : 'text/plain; charset=utf-8',
          'Content-Disposition': `attachment; filename="${downloadName}"`,
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'no-store',
        },
      });
    }

    return NextResponse.json({
      file: {
        path: file.path,
        hash: file.hash,
        content: file.isBinary ? '' : file.content.toString('utf-8'),
        isBinary: file.isBinary,
        size: file.size,
      },
    });
  } catch (err) {
    return jsonError(400, err);
  }
}
