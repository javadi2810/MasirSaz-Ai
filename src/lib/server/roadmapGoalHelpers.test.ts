import assert from 'node:assert/strict';
import test from 'node:test';
import {
  formatUserChatRequirements,
  sanitizeGoalRequirements,
} from './roadmapGoalHelpers';

test('formatUserChatRequirements prioritizes user messages and respects empty inputs', () => {
  assert.equal(formatUserChatRequirements([], 'گفتگو'), '');
  assert.equal(formatUserChatRequirements(null, 'گفتگو'), '');

  const formatted = formatUserChatRequirements(
    [
      { role: 'user', content: 'می‌خواهم فیلتر قیمت و مقایسه دو محصول داشته باشم' },
      { role: 'assistant', content: 'بله، این دو ویژگی بسیار مفید هستند.' },
      { role: 'user', content: 'پنل ادمین نمی‌خواهم و فقط کلاینت‌ساید باشد' },
    ],
    'گفتگوی هدف'
  );
  assert.match(formatted, /^گفتگوی هدف:/);
  assert.match(formatted, /- کاربر: می‌خواهم فیلتر قیمت و مقایسه دو محصول داشته باشم/);
  assert.match(formatted, /- کاربر: پنل ادمین نمی‌خواهم و فقط کلاینت‌ساید باشد/);
  assert.match(formatted, /- مشاور:/);
});

test('sanitizeGoalRequirements filters out nonexistent stageIds and deduplicates', () => {
  const valid = new Set(['stage-1-1', 'stage-2-1']);
  const result = sanitizeGoalRequirements(
    [
      { requirement: 'دانلود پوشه به صورت ZIP', stageIds: ['stage-1-1', 'ghost-stage', 'stage-1-1'] },
      { requirement: 'دانلود پوشه به صورت ZIP', stageIds: ['stage-2-1'] },
      { requirement: 'جستجوی زنده فایل‌ها', stageIds: ['stage-2-1'] },
      { requirement: '', stageIds: ['stage-1-1'] },
    ],
    valid
  );
  assert.deepEqual(result, [
    { requirement: 'دانلود پوشه به صورت ZIP', stageIds: ['stage-1-1'] },
    { requirement: 'جستجوی زنده فایل‌ها', stageIds: ['stage-2-1'] },
  ]);
});
