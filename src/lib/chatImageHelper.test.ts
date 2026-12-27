import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  extractImageBlockFromReply,
  findLatestImageAttachments,
  inferFallbackImageRequest,
  looksLikeImagePromise,
} from './chatImageHelper';

test('extractImageBlockFromReply parses standard, unclosed, and json-wrapped image blocks', () => {
  const std = extractImageBlockFromReply(
    'در حال تولید...\n```masirsaz-image\n{"prompt":"A cinematic portrait","aspectRatio":"3:4"}\n```'
  );
  assert.deepEqual(std.imageRequest, { prompt: 'A cinematic portrait', aspectRatio: '3:4' });
  assert.equal(std.cleanReply, 'در حال تولید...');

  const unclosed = extractImageBlockFromReply(
    'باشه!\n```masirsaz-image\n{"prompt":"Studio retouch", "aspectRatio":"1:1",}'
  );
  assert.deepEqual(unclosed.imageRequest, { prompt: 'Studio retouch', aspectRatio: '1:1' });
  assert.equal(unclosed.cleanReply, 'باشه!');

  const jsonWrapped = extractImageBlockFromReply(
    'حتما\n```json\n{"prompt":"Print-ready portrait","aspectRatio":"3:4"}\n```'
  );
  assert.deepEqual(jsonWrapped.imageRequest, { prompt: 'Print-ready portrait', aspectRatio: '3:4' });
});

test('looksLikeImagePromise matches Persian portrait promises without flagging code replies', () => {
  assert.equal(
    looksLikeImagePromise(
      'حتماً؛ عکس را به یک پرتره شیک و مناسب چاپ تبدیل می‌کنم، با حفظ دقیق چهره، هویت و ژست شما و بدون تغییر مصنوعی در ظاهر.'
    ),
    true
  );
  assert.equal(
    looksLikeImagePromise('فایل src/Hero.tsx را بررسی کردم و تگ img عکس را اصلاح می‌کنم.'),
    false
  );
});

test('inferFallbackImageRequest catches follow-up "انجام بده خب" after a photo attachment', () => {
  const history = [
    {
      role: 'user',
      content: 'عکس منو ادیت کن و یه چیز قشنگ درست کن میخوام چاپ کنم',
      attachments: [
        {
          id: 'att1',
          name: 'me.png',
          kind: 'image' as const,
          mimeType: 'image/png',
          size: 1200,
          data: 'AAAA',
        },
      ],
    },
    { role: 'assistant', content: 'چه سبکی دوست دارید؟' },
    { role: 'user', content: 'انجام بده خب' },
  ];

  const latestImages = findLatestImageAttachments(history);
  assert.equal(latestImages.length, 1);
  assert.equal(latestImages[0].mimeType, 'image/png');

  const inferred = inferFallbackImageRequest({
    cleanReply:
      'حتماً؛ عکس را به یک پرتره شیک و مناسب چاپ تبدیل می‌کنم، با حفظ دقیق چهره، هویت و ژست شما.',
    history,
  });
  assert.ok(inferred);
  assert.equal(inferred.aspectRatio, '3:4');
  assert.match(inferred.prompt, /preserve the exact face/i);
});
