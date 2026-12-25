import assert from 'node:assert/strict';
import test from 'node:test';
import type { ProjectCritique, ProjectData } from '@/types';
import { createDefaultProject } from '@/lib/storage';
import {
  applyReviewResultInProject,
  applyStageUpdateInProject,
  saveStageHistoryInProject,
  toggleStageDoneInProject,
} from './useProjectManager';

function makeProjectWithStage(): ProjectData {
  const base = createDefaultProject();
  return {
    ...base,
    repoId: 'owner__repo_1234',
    roadmap: {
      ...base.roadmap,
      phases: [
        {
          id: 'ph_1',
          title: 'Phase 1',
          description: '',
          stages: [
            {
              id: 'st_1',
              title: 'Initial Stage',
              description: 'desc',
              priority: 'high',
              targetFiles: ['src/App.tsx'],
              commitMessage: 'feat: initial stage',
              prompt: 'old prompt',
              done: false,
            },
          ],
        },
      ],
    },
  };
}

test('toggleStageDoneInProject toggles matching stage only', () => {
  const p = makeProjectWithStage();
  const next = toggleStageDoneInProject(p, 'ph_1', 'st_1');
  assert.equal(next.roadmap.phases[0].stages[0].done, true);
  assert.equal(toggleStageDoneInProject(next, 'ph_1', 'st_1').roadmap.phases[0].stages[0].done, false);
});

test('saveStageHistoryInProject and applyStageUpdateInProject update stage safely', () => {
  const p = makeProjectWithStage();
  const msg = { id: 'm1', role: 'user' as const, content: 'hi', createdAt: new Date().toISOString() };
  const withHist = saveStageHistoryInProject(p, 'st_1', [msg]);
  assert.equal(withHist.roadmap.phases[0].stages[0].chatHistory?.length, 1);

  const updated = applyStageUpdateInProject(
    withHist,
    'st_1',
    { title: 'Updated Stage', prompt: 'new prompt' },
    [msg]
  );
  assert.equal(updated.roadmap.phases[0].stages[0].title, 'Updated Stage');
  assert.equal(updated.roadmap.phases[0].stages[0].prompt, 'new prompt');
  assert.equal(updated.roadmap.phases[0].stages[0].chatHistory?.length, 1);
});

test('applyReviewResultInProject rejects stale repoId and applies matching review', () => {
  const p = makeProjectWithStage();
  const critique: ProjectCritique = {
    overview: 'solid overview',
    strengths: [],
    weaknesses: [],
    architectureNotes: 'clean',
    nextPriority: 'tests',
    reviewedAt: new Date().toISOString(),
  };

  const ignored = applyReviewResultInProject(p, p.id, 'other__repo_9999', critique, [], 'abc1234');
  assert.equal(ignored, p);

  const applied = applyReviewResultInProject(p, p.id, p.repoId, critique, [], 'abc1234');
  assert.equal(applied.review?.critique?.overview, 'solid overview');
  assert.equal(applied.review?.critique?.commitHash, 'abc1234');
  assert.equal(applied.review?.lastReviewedRepoId, p.repoId);
});
