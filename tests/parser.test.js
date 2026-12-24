import assert from 'node:assert/strict';
import test from 'node:test';

import { enhanceWithGemini } from '../shared/gemini-parser.js';
import { parseRawPost } from '../shared/rule-parser.js';
import { createEmptyDataset, mergeAndPruneDataset } from '../shared/schema.js';
import { SAMPLE_POSTS } from './fixtures/tainan-posts.js';

test('解析標準台南羽球臨打貼文並自動對應球館行政區', () => {
  const res = parseRawPost(SAMPLE_POSTS.structuredTainan);
  assert.equal(res.isPickupGame, true);
  assert.equal(res.sessions.length, 1);

  const s = res.sessions[0];
  assert.equal(s.postId, 'fb_100001');
  assert.equal(s.date, '2026-12-20');
  assert.equal(s.dayOfWeek, '日');
  assert.equal(s.startTime, '19:00');
  assert.equal(s.endTime, '21:00');
  assert.equal(s.timeSlot, 'evening');
  assert.equal(s.venueName, '勁拍羽球館');
  assert.equal(s.district, '永康區');
  assert.equal(s.feeMale, 200);
  assert.equal(s.feeFemale, 180);
  assert.equal(s.feeMin, 180);
  assert.equal(s.feeMax, 200);
  assert.equal(s.shuttleBrand, 'RSL 4');
  assert.deepEqual(s.levelGradeRange, [4, 7]);
  assert.equal(s.levelGradeExplicit, true);
  assert.ok(s.levelText.includes('初上-中下'));
  assert.ok(s.levelTags.includes('初階'));
  assert.ok(s.levelTags.includes('初中階'));
  assert.equal(s.spotsLeft, 3);
  assert.equal(s.isFull, false);
  assert.equal(s.contact.lineId, 'tainan_badmin88');
  assert.equal(s.contact.method, 'comment_or_line');
  assert.ok(s.parseConfidence >= 0.9);
});

test('解析口語化貼文（相對日期明晚、中文時間半點、LINE 連結、保留原文程度）', () => {
  const res = parseRawPost(SAMPLE_POSTS.colloquialShort);
  assert.equal(res.isPickupGame, true);
  assert.equal(res.sessions.length, 1);

  const s = res.sessions[0];
  assert.equal(s.date, '2026-12-19');
  assert.equal(s.dayOfWeek, '六');
  assert.equal(s.startTime, '19:30');
  assert.equal(s.endTime, '21:30');
  assert.equal(s.timeSlot, 'evening');
  assert.equal(s.venueName, '順天羽球館');
  assert.equal(s.district, '北區');
  assert.equal(s.feeMin, 180);
  assert.equal(s.spotsLeft, 2);
  assert.equal(s.contact.lineUrl, 'https://line.me/ti/p/~meimei_play');
  assert.ok(s.levelText.includes('歡樂新手到初級'));
  assert.ok(s.levelTags.includes('新手'));
  assert.ok(s.levelTags.includes('初階'));
  assert.deepEqual(s.levelGradeRange, [1, 5]);
  assert.equal(s.levelGradeExplicit, false);
});

test('一篇多場次貼文自動拆分並繼承球館、費用與各自額滿狀態', () => {
  const res = parseRawPost(SAMPLE_POSTS.multiSessionPost);
  assert.equal(res.isPickupGame, true);
  assert.equal(res.sessions.length, 3);

  const [sat, sun, tue] = res.sessions;
  assert.equal(sat.date, '2026-12-19');
  assert.equal(sat.startTime, '14:00');
  assert.equal(sat.timeSlot, 'afternoon');
  assert.equal(sat.venueName, '飛迅羽球仁德旗艦館');
  assert.equal(sat.district, '仁德區');
  assert.equal(sat.spotsLeft, 4);
  assert.equal(sat.isFull, false);
  assert.equal(sat.feeMin, 200);

  assert.equal(sun.date, '2026-12-20');
  assert.equal(sun.startTime, '09:00');
  assert.equal(sun.timeSlot, 'morning');
  assert.equal(sun.isFull, true);
  assert.equal(sun.spotsLeft, 0);

  assert.equal(tue.date, '2026-12-22');
  assert.equal(tue.startTime, '20:00');
  assert.equal(tue.timeSlot, 'evening');
  assert.equal(tue.spotsLeft, 2);
  assert.equal(tue.isFull, false);
});

test('自動過濾二手賣拍廣告貼文', () => {
  const res = parseRawPost(SAMPLE_POSTS.equipmentSaleAd);
  assert.equal(res.isPickupGame, false);
  assert.equal(res.sessions.length, 0);
  assert.ok(res.skipReason.includes('裝備交易'));
});

test('正確處理跨年日期（12月底發隔年1月場次）與安平區球館辨識', () => {
  const res = parseRawPost(SAMPLE_POSTS.yearBoundaryPost);
  assert.equal(res.isPickupGame, true);
  const s = res.sessions[0];
  assert.equal(s.date, '2027-01-02');
  assert.equal(s.startTime, '14:00');
  assert.equal(s.endTime, '16:00');
  assert.equal(s.venueName, '超強羽球館');
  assert.equal(s.district, '安平區');
  assert.equal(s.shuttleBrand, 'Yonex AS-30');
});

test('mergeAndPruneDataset 正確覆寫已編輯貼文、清除過期場次與範例資料', () => {
  const now = new Date('2026-12-18T12:00:00+08:00');
  const initial = createEmptyDataset();
  initial.sources = [{ groupId: 'sample-tainan-badminton', groupName: '範例資料' }];
  initial.sessions = [
    ...parseRawPost(SAMPLE_POSTS.structuredTainan).sessions,
    {
      ...parseRawPost(SAMPLE_POSTS.colloquialShort).sessions[0],
      sessionId: 'sample_demo_1',
      postId: 'sample_demo',
      groupId: 'sample-tainan-badminton',
      date: '2026-12-19',
    },
    {
      ...parseRawPost(SAMPLE_POSTS.colloquialShort).sessions[0],
      sessionId: 'fb_old_2026-12-10_1900',
      postId: 'fb_old',
      date: '2026-12-10',
    },
  ];

  const incoming = [
    ...parseRawPost(SAMPLE_POSTS.editedToFull).sessions,
    ...parseRawPost(SAMPLE_POSTS.multiSessionPost).sessions,
  ];

  const { dataset, summary } = mergeAndPruneDataset(initial, incoming, {
    now,
    keepPastDays: 1,
    source: {
      groupId: 'tainan-group',
      groupName: '台南羽球臨打',
      groupUrl: 'https://www.facebook.com/groups/tainanbadminton',
    },
  });

  assert.equal(summary.prunedCount, 1);
  assert.equal(summary.updatedCount, 1);
  assert.equal(summary.addedCount, 3);
  assert.equal(dataset.sessions.length, 4);
  assert.equal(dataset.sessions.some((s) => s.groupId === 'sample-tainan-badminton'), false);
  assert.equal(dataset.sources.some((s) => s.groupId === 'sample-tainan-badminton'), false);

  const updated = dataset.sessions.find((s) => s.postId === 'fb_100001');
  assert.equal(updated.isFull, true);
  assert.equal(updated.spotsLeft, 0);
  assert.equal(dataset.sessions.some((s) => s.postId === 'fb_old'), false);
});

test('enhanceWithGemini 在正常回傳時升級欄位，在失敗時優雅回退', async () => {
  const ruleResult = parseRawPost(SAMPLE_POSTS.colloquialShort);

  const okFetch = async () => ({
    ok: true,
    json: async () => ({
      candidates: [
        {
          content: {
            parts: [
              {
                text: JSON.stringify([
                  {
                    postId: ruleResult.postId,
                    isPickupGame: true,
                    sessions: [
                      {
                        date: '2026-12-19',
                        startTime: '19:30',
                        endTime: '21:30',
                        district: '北區',
                        venueName: '順天羽球館',
                        feeMale: 180,
                        feeFemale: 180,
                        feeText: '$180（含勝利藍蓋）',
                        shuttleBrand: '勝利 藍蓋',
                        levelTags: ['新手', '初階'],
                        levelGradeRange: [1, 5],
                        levelText: '歡樂新手到初級都歡迎',
                        spotsLeft: 2,
                        isFull: false,
                      },
                    ],
                  },
                ]),
              },
            ],
          },
        },
      ],
    }),
  });

  const { enhancedMap, errors } = await enhanceWithGemini(
    [{ rawPost: SAMPLE_POSTS.colloquialShort, ruleResult }],
    { apiKey: 'test-key', fetchImpl: okFetch },
  );

  assert.equal(errors.length, 0);
  assert.equal(enhancedMap.get(ruleResult.postId).sessions[0].parseSource, 'gemini');

  // 模擬 429 額度不足回退
  const failFetch = async () => ({
    ok: false,
    status: 429,
    text: async () => 'Quota exceeded',
  });

  const fallback = await enhanceWithGemini(
    [{ rawPost: SAMPLE_POSTS.colloquialShort, ruleResult }],
    { apiKey: 'test-key', fetchImpl: failFetch },
  );
  assert.equal(fallback.enhancedMap.size, 0);
  assert.equal(fallback.errors.length, 1);
});
