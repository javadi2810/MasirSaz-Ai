import { NextRequest, NextResponse } from '@/lib/server/nextServerShim';
import { pullExistingRepoDetailed } from '@/lib/server/gitService';
import { getRepoWorkingTreeChanges } from '@/lib/server/repoEditorService';
import { jsonError, readGitHubToken } from '@/lib/server/http';

export const runtime = 'nodejs';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ repoId: string }> }
) {
  const params = await context.params;
  const repoId = String(params.repoId);
  const body = await req.json().catch(() => ({}));
  const confirmOverwriteLocalChanges = body?.confirmOverwriteLocalChanges === true;

  try {
    const workingTree = await getRepoWorkingTreeChanges(repoId).catch(() => ({
      modifiedFiles: [],
      isGitRepo: false,
    }));

    if (workingTree.modifiedFiles.length > 0 && !confirmOverwriteLocalChanges) {
      return NextResponse.json(
        {
          error:
            'این ریپازیتوری دارای تغییرات ویرایش‌شده محلی است. اگر الان Pull بزنید همه تغییرات این‌جا پاک می‌شوند. ابتدا فایل‌های جدید را دانلود و در گیت‌هابتان Push کنید، سپس Pull بزنید.',
          code: 'LOCAL_CHANGES_PRESENT',
          modifiedFiles: workingTree.modifiedFiles,
        },
        { status: 409 }
      );
    }

    const { summary, tokenIgnored } = await pullExistingRepoDetailed(
      repoId,
      readGitHubToken(req.headers),
      { forceReset: confirmOverwriteLocalChanges }
    );
    return NextResponse.json({
      repo: summary,
      discardedLocalChanges: Boolean(
        confirmOverwriteLocalChanges && workingTree.modifiedFiles.length > 0
      ),
      ...(tokenIgnored ? { tokenIgnored: true } : {}),
    });
  } catch (err) {
    return jsonError(400, err);
  }
}
