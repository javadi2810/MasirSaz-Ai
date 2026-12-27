import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { computeLineDiff } from '../lineDiff';
import {
  extractEditorPayload,
  pickStrongestEditorDraft,
  sanitizeEditorEdits,
} from '../../app-api/ai/code-editor/route';
import { REPOS_BASE_DIR } from './gitService';
import {
  createCommitZipArchive,
  createWorkingTreeZipArchive,
  getCommitFileContent,
  getRepoFileDiff,
  getRepoRecentCommitsWithFiles,
  getRepoWorkingTreeChanges,
  isValidCommitHash,
  revertRepoFile,
  saveRepoFile,
} from './repoEditorService';

test('isValidCommitHash validates strict git hex hashes only', () => {
  assert.equal(isValidCommitHash('abc1234'), true);
  assert.equal(isValidCommitHash('0123456789abcdef0123456789abcdef01234567'), true);
  assert.equal(isValidCommitHash('abc12'), false);
  assert.equal(isValidCommitHash('--exec=sh'), false);
  assert.equal(isValidCommitHash('../HEAD'), false);
  assert.equal(isValidCommitHash('abc1234;rm'), false);
  assert.equal(isValidCommitHash(''), false);
});

test('sanitizeEditorEdits blocks traversal, .git, metadata, and null bytes', () => {
  const result = sanitizeEditorEdits([
    { path: '../secret.txt', summary: 'bad', content: 'x' },
    { path: '.git/config', summary: 'bad', content: 'x' },
    { path: '.masirsaz-meta.json', summary: 'bad', content: 'x' },
    { path: 'src/a\0b.ts', summary: 'bad', content: 'x' },
    { path: 'src/no-content.ts', summary: 'bad', content: 123 },
    { path: '/src\\components\\Good.tsx', summary: 'ok', content: 'export const x = 1;' },
  ]);
  assert.equal(result.length, 1);
  assert.equal(result[0].path, 'src/components/Good.tsx');
  assert.equal(result[0].content, 'export const x = 1;');
});

test('computeLineDiff detects identical, added, removed, and replaced lines', () => {
  const same = computeLineDiff('a\nb', 'a\nb');
  assert.equal(same.hasChanges, false);
  assert.equal(same.added, 0);
  assert.equal(same.removed, 0);

  const changed = computeLineDiff('line1\nold\nline3', 'line1\nnew1\nnew2\nline3');
  assert.equal(changed.hasChanges, true);
  assert.equal(changed.removed, 1);
  assert.equal(changed.added, 2);
  assert.deepEqual(
    changed.lines.map((l) => l.kind),
    ['same', 'remove', 'add', 'add', 'same']
  );
});

test('repoEditorService supports saving, diffing, reverting, 3-commit downloads, and ZIP export', async () => {
  const repoId = `test_editor_${Date.now().toString(36)}`;
  const repoDir = path.join(REPOS_BASE_DIR, repoId);
  await fs.mkdir(repoDir, { recursive: true });

  const git = (args: string[]) =>
    execFileSync('git', args, {
      cwd: repoDir,
      encoding: 'utf-8',
      shell: false,
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: 'Tester',
        GIT_AUTHOR_EMAIL: 'tester@example.com',
        GIT_COMMITTER_NAME: 'Tester',
        GIT_COMMITTER_EMAIL: 'tester@example.com',
      },
    }).trim();

  try {
    git(['init']);
    await fs.writeFile(path.join(repoDir, 'app.ts'), 'export const v = 1;\n', 'utf-8');
    git(['add', '.']);
    git(['commit', '-m', 'commit 1']);

    await fs.writeFile(path.join(repoDir, 'app.ts'), 'export const v = 2;\n', 'utf-8');
    await fs.writeFile(path.join(repoDir, 'util.ts'), 'export const u = true;\n', 'utf-8');
    git(['add', '.']);
    git(['commit', '-m', 'commit 2']);

    await fs.writeFile(path.join(repoDir, 'app.ts'), 'export const v = 3;\n', 'utf-8');
    git(['add', '.']);
    git(['commit', '-m', 'commit 3']);

    const commits = await getRepoRecentCommitsWithFiles(repoId, 3);
    assert.equal(commits.length, 3);
    assert.equal(commits[0].message, 'commit 3');
    assert.equal(commits[1].message, 'commit 2');
    assert.equal(commits[2].message, 'commit 1');
    assert.equal(commits[1].files.some((f) => f.path === 'util.ts'), true);

    const oldFile = await getCommitFileContent(repoId, commits[2].fullHash, 'app.ts');
    assert.equal(oldFile.content.toString('utf-8'), 'export const v = 1;\n');
    assert.equal(oldFile.isBinary, false);

    const commitZip = await createCommitZipArchive(repoId, commits[1].fullHash);
    assert.equal(commitZip.buffer.subarray(0, 2).toString('ascii'), 'PK');

    await assert.rejects(() => saveRepoFile(repoId, '../escape.ts', 'nope'));
    await assert.rejects(() => saveRepoFile(repoId, '.git/HEAD', 'nope'));
    await assert.rejects(() => saveRepoFile(repoId, 'bin.dat', 'a\0b'));

    await saveRepoFile(repoId, 'app.ts', 'export const v = 99;\n');
    const diff = await getRepoFileDiff(repoId, 'app.ts');
    assert.equal(diff.hasChanges, true);
    assert.equal(diff.original, 'export const v = 3;\n');
    assert.equal(diff.current, 'export const v = 99;\n');

    const changes = await getRepoWorkingTreeChanges(repoId);
    assert.equal(changes.modifiedFiles.some((f) => f.path === 'app.ts'), true);

    const workZip = await createWorkingTreeZipArchive(repoId);
    assert.equal(workZip.buffer.subarray(0, 2).toString('ascii'), 'PK');

    const reverted = await revertRepoFile(repoId, 'app.ts');
    assert.equal(reverted.content, 'export const v = 3;\n');
  } finally {
    await fs.rm(repoDir, { recursive: true, force: true });
  }
});

test('createWorkingTreeZipArchive outputs clean filename and flat entries for local scratch workspaces', async () => {
  const repoId = 'local_my-new-site_a1b2c3d4';
  const repoDir = path.join(REPOS_BASE_DIR, repoId);
  await fs.mkdir(path.join(repoDir, 'css'), { recursive: true });
  try {
    await fs.writeFile(path.join(repoDir, 'index.html'), '<h1>Hello</h1>', 'utf-8');
    await fs.writeFile(path.join(repoDir, 'css', 'style.css'), 'body{}', 'utf-8');
    await fs.writeFile(path.join(repoDir, '.masirsaz-meta.json'), '{}', 'utf-8');

    const flatZip = await createWorkingTreeZipArchive(repoId, { flat: true });
    assert.equal(flatZip.filename, 'my-new-site.zip');
    assert.equal(flatZip.buffer.subarray(0, 2).toString('ascii'), 'PK');
    const flatText = flatZip.buffer.toString('utf-8');
    assert.equal(flatText.includes('index.html'), true);
    assert.equal(flatText.includes('css/style.css'), true);
    assert.equal(flatText.includes('my-new-site/index.html'), false);
    assert.equal(flatText.includes('.masirsaz-meta.json'), false);

    const nestedZip = await createWorkingTreeZipArchive(repoId, { flat: false });
    assert.equal(nestedZip.filename, 'my-new-site.zip');
    const nestedText = nestedZip.buffer.toString('utf-8');
    assert.equal(nestedText.includes('my-new-site/index.html'), true);
  } finally {
    await fs.rm(repoDir, { recursive: true, force: true });
  }
});

test('extractEditorPayload unwraps double-wrapped JSON and pickStrongestEditorDraft prefers drafts with edits', () => {
  const inner = JSON.stringify({
    reply: 'فایل اصلاح شد.',
    edits: [{ path: 'index.html', summary: 'بهبود ساختار', content: '<main>ok</main>' }],
  });
  const outer = JSON.stringify({ reply: inner, edits: [] });
  const parsed = extractEditorPayload(outer);
  assert.equal(parsed.reply, 'فایل اصلاح شد.');
  assert.equal(parsed.edits.length, 1);
  assert.equal(parsed.edits[0].path, 'index.html');

  const chosen = pickStrongestEditorDraft([
    { label: 'Model A', cfg: { provider: 'server_gemini' }, reply: 'توضیح', edits: [], images: [], rawText: '' },
    {
      label: 'Model B',
      cfg: { provider: 'server_gemini' },
      reply: 'کد آماده',
      edits: parsed.edits,
      images: [],
      rawText: '',
    },
  ]);
  assert.equal(chosen.label, 'Model B');
});

test('extractEditorPayload salvages edits from fragmented and partially escaped JSON output', () => {
  const broken = `"path": "index.html",
      "summary": "افزودن JSZip",
      "content": "<!DOCTYPE html>\\n<html><body><script src=\\"app.js\\"></script></body></html>"
    },
    {
      "path": "app.js",
      "summary": "منطق ZIP",
      "content": "console.log('ok');"
    }
  ],
  \\"images\\": [],
  \\"deletes\\": [{\\"path\\": \\"old.js\\", \\"reason\\": \\"قدیمی\\"}]
}`;
  const parsed = extractEditorPayload(broken);
  assert.equal(parsed.edits.length, 2);
  assert.equal(parsed.edits[0].path, 'index.html');
  assert.equal(parsed.edits[0].content.includes('<script src="app.js"></script>'), true);
  assert.equal(parsed.edits[1].path, 'app.js');
  assert.equal(parsed.edits[1].content, "console.log('ok');");
  assert.equal(parsed.deletes.length, 1);
  assert.equal(parsed.deletes[0].path, 'old.js');
  assert.equal(parsed.reply.includes('"path"'), false);
});



