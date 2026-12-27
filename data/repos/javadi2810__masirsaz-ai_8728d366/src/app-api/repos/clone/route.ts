import { NextRequest, NextResponse } from '@/lib/server/nextServerShim';
import {
  cloneOrPullRepo,
  LocalChangesProtectedError,
  parseAndValidateGitHubUrl,
} from '@/lib/server/gitService';
import { getRepoWorkingTreeChanges } from '@/lib/server/repoEditorService';
import { jsonError, readGitHubToken } from '@/lib/server/http';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const confirmOverwriteLocalChanges = body?.confirmOverwriteLocalChanges === true;

  try {
    const url = String(body?.url || '').trim();
    if (!url) {
      return NextResponse.json({ error: 'لطفاً آدرس ریپازیتوری گیت‌هاب را وارد کنید.' }, { status: 400 });
    }

    const parsed = parseAndValidateGitHubUrl(url);
    const workingTree = await getRepoWorkingTreeChanges(parsed.id).catch(() => ({
      modifiedFiles: [],
      isGitRepo: false,
    }));

    if (workingTree.modifiedFiles.length > 0 && !confirmOverwriteLocalChanges) {
      return NextResponse.json(
        {
          error:
            'این ریپازیتوری دارای تغییرات ویرایش‌شده محلی است. اگر الان کلون یا Pull بزنید ممکن است تغییرات شما با نسخه گیت‌هاب جایگزین و پاک شوند. ابتدا فایل‌هایی که تغییر داده‌اید را دانلود کنید.',
          code: 'LOCAL_CHANGES_PRESENT',
          repoId: parsed.id,
          modifiedFiles: workingTree.modifiedFiles,
        },
        { status: 409 }
      );
    }

    const { summary, action, tokenIgnored } = await cloneOrPullRepo(
      url,
      readGitHubToken(req.headers),
      { forceReset: confirmOverwriteLocalChanges }
    );
    return NextResponse.json({
      repo: summary,
      action,
      discardedLocalChanges: Boolean(
        confirmOverwriteLocalChanges && workingTree.modifiedFiles.length > 0
      ),
      ...(tokenIgnored ? { tokenIgnored: true } : {}),
    });
  } catch (err) {
    if (err instanceof LocalChangesProtectedError) {
      return NextResponse.json(
        {
          error: err.message,
          code: err.code,
          repoId: err.repoId,
          modifiedFiles: err.modifiedFiles,
        },
        { status: 409 }
      );
    }
    return jsonError(400, err);
  }
}
