import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  PRESET_EDITOR_SKILLS,
  buildPresetSkillItem,
  formatEditorSkillsContext,
  getEnabledEditorSkills,
  normalizeSkillRepoSlug,
} from './editorSkills';

describe('editorSkills helpers', () => {
  it('includes all 5 curated GitHub skill presets', () => {
    const slugs = PRESET_EDITOR_SKILLS.map((p) => p.repoSlug);
    assert.deepEqual(slugs, [
      'meta/astryx',
      'Nutlope/hallmark',
      'lucasmarkes/hairline',
      'serafimcloud/21st',
      'heydamir/unslop',
    ]);
  });

  it('normalizes GitHub URLs and shorthand slugs safely', () => {
    assert.equal(normalizeSkillRepoSlug('https://github.com/meta/astryx'), 'meta/astryx');
    assert.equal(normalizeSkillRepoSlug('https://github.com/Nutlope/hallmark.git'), 'Nutlope/hallmark');
    assert.equal(normalizeSkillRepoSlug('heydamir/unslop'), 'heydamir/unslop');
    assert.equal(normalizeSkillRepoSlug('https://evil.com/meta/astryx'), null);
    assert.equal(normalizeSkillRepoSlug('not-a-repo'), null);
    assert.equal(normalizeSkillRepoSlug('../secret'), null);
  });

  it('formats only enabled skills into AI code editor prompt context', () => {
    const s1 = buildPresetSkillItem(PRESET_EDITOR_SKILLS[0]);
    const s2 = { ...buildPresetSkillItem(PRESET_EDITOR_SKILLS[1]), enabled: false };

    const enabled = getEnabledEditorSkills([s1, s2]);
    assert.equal(enabled.length, 1);
    assert.equal(enabled[0].repoSlug, 'meta/astryx');

    const ctx = formatEditorSkillsContext([s1, s2]);
    assert.deepEqual(ctx.activeSkillNames, ['Astryx (Meta)']);
    assert.ok(ctx.text.includes('meta/astryx'));
    assert.ok(!ctx.text.includes('Nutlope/hallmark'));

    const empty = formatEditorSkillsContext([]);
    assert.equal(empty.text, '');
    assert.deepEqual(empty.activeSkillNames, []);
  });
});
