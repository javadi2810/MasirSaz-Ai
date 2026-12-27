import { NextRequest, NextResponse } from '@/lib/server/nextServerShim';
import { createCommitZipArchive } from '@/lib/server/repoEditorService';
import { jsonError, readGitHubToken } from '@/lib/server/http';

export const runtime = 'nodejs';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ repoId: string }> }
) {
  const params = await context.params;

  try {
    const hash = String(req.nextUrl.searchParams.get('hash') || '').trim();
    if (!hash) {
      return NextResponse.json({ error: 'شناسه کامیت مشخص نشده است.' }, { status: 400 });
    }
    const { buffer, filename } = await createCommitZipArchive(String(params.repoId), hash, {
      githubToken: readGitHubToken(req.headers),
    });
    const safeName = filename.replace(/[^a-zA-Z0-9._-]/g, '_');
    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="${safeName}"`,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    return jsonError(400, err);
  }
}
