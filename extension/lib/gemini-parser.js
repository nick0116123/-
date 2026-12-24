/**
 * 選配免費 Google Gemini API 解析器（Track 2）
 *
 * 僅於使用者在擴充功能設定中填入免費 Gemini API Key 且開啟 AI 輔助時運作。
 * 採用批次呼叫（每批最多 6 篇）與 Strict JSON Output 節省免費額度，
 * 若發生網路錯誤或額度不足，自動無縫回退至 Track 1 規則引擎結果。
 */

import {
  buildSessionId,
  getDayOfWeekFromIso,
  getTaiwanDateParts,
  STANDARD_LEVEL_TAGS,
} from './schema.js';
import { classifyTimeSlot } from './rule-parser.js';
import { matchTainanDistrict, matchTainanVenue, TAINAN_DISTRICTS } from './tainan-venues.js';

const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';

function buildPrompt(postsBatch, referenceDateIso) {
  const inputList = postsBatch.map((item) => ({
    postId: item.postId,
    postedAt: item.postedAt,
    authorName: item.authorName,
    rawText: item.rawText.slice(0, 1500),
  }));

  return `你是專精「台灣台南羽球臨打」FB 貼文的資料抽取專家。
今天的台灣日期為 ${referenceDateIso}（UTC+8）。
請解析以下每篇貼文，輸出 JSON 陣列。

重要規則：
1. 如果貼文不是羽球臨打招募（例如賣球拍、二手裝備、穿線廣告、純提問），設 isPickupGame = false 且 sessions = []。
2. 如果一篇貼文列出多個打球日期或時段，請拆分成多筆 sessions。
3. date 必須是 YYYY-MM-DD（依據 postedAt 與台灣時區推算明確日期；真的推不出來才填 null）。
4. startTime 與 endTime 使用 24 小時制 HH:MM（例如 "19:00"、"21:00"）。
5. district 必須盡量對應台南市行政區（如：${TAINAN_DISTRICTS.slice(0, 14).join('、')}）。
6. 程度請同時填寫三欄：
   - levelText：盡量「原汁原味保留」貼文原本寫的程度說法（例如「初上～中下（4-7級）」、「歡樂新手不爆殺」、「6-8級」），不要過度改寫。
   - levelTags：依「台灣羽球推廣協會 1–18 級分級表」從以下標準階段選擇一或多個：新手（1-3級）、初階（4-5級）、初中階（6-7級/零打中下）、中階（8-9級）、中進階（10-12級/零打中上）、高階（13-18級）。只填階段名稱：${STANDARD_LEVEL_TAGS.join('、')}。
   - levelGradeRange：若貼文有明寫級數或可推估，填 [最低級, 最高級]（1~18 整數陣列），否則填 null。
7. 如果貼文標示已滿、額滿、徵滿、截止，設 isFull = true 且 spotsLeft = 0。

請只輸出符合此結構的 JSON 陣列（不要任何 Markdown 說明文字）：
[
  {
    "postId": "字串",
    "isPickupGame": true,
    "sessions": [
      {
        "date": "YYYY-MM-DD 或 null",
        "startTime": "HH:MM 或 null",
        "endTime": "HH:MM 或 null",
        "district": "台南行政區或 null",
        "venueName": "球館名稱或 null",
        "feeMale": 200,
        "feeFemale": 180,
        "feeText": "費用摘要或 null",
        "shuttleBrand": "用球品牌或 null",
        "levelTags": ["初階", "初中階"],
        "levelGradeRange": [4, 7],
        "levelText": "貼文原本寫的程度文字或 null",
        "spotsLeft": 2,
        "isFull": false,
        "courtInfo": "場地數或人數上限或 null",
        "lineId": "LINE ID 或 null",
        "lineUrl": "LINE 連結或 null",
        "contactNote": "報名方式摘要"
      }
    ]
  }
]

待解析貼文：
${JSON.stringify(inputList, null, 2)}`;
}

/**
 * 將單筆 Gemini 回傳的 session 與原規則解析基礎欄位合併並正規化。
 */
function normalizeGeminiSession(aiSession, ruleFallback, rawPost, idx, customVenues = []) {
  const venueInfo = aiSession.venueName
    ? matchTainanVenue(aiSession.venueName, customVenues)
    : null;

  const district = aiSession.district
    || venueInfo?.district
    || matchTainanDistrict(aiSession.venueName || '')
    || ruleFallback?.district
    || null;

  const venueName = venueInfo?.venueName || aiSession.venueName || ruleFallback?.venueName || null;
  const date = typeof aiSession.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(aiSession.date)
    ? aiSession.date
    : (ruleFallback?.date || null);
  const startTime = typeof aiSession.startTime === 'string' && /^\d{2}:\d{2}$/.test(aiSession.startTime)
    ? aiSession.startTime
    : (ruleFallback?.startTime || null);
  const endTime = typeof aiSession.endTime === 'string' && /^\d{2}:\d{2}$/.test(aiSession.endTime)
    ? aiSession.endTime
    : (ruleFallback?.endTime || null);

  const feeMale = typeof aiSession.feeMale === 'number' ? aiSession.feeMale : (ruleFallback?.feeMale ?? null);
  const feeFemale = typeof aiSession.feeFemale === 'number' ? aiSession.feeFemale : (ruleFallback?.feeFemale ?? null);
  const validFees = [feeMale, feeFemale].filter((v) => typeof v === 'number' && v > 0);
  const feeMin = validFees.length > 0 ? Math.min(...validFees) : (ruleFallback?.feeMin ?? null);
  const feeMax = validFees.length > 0 ? Math.max(...validFees) : (ruleFallback?.feeMax ?? null);

  const validLevelTags = Array.isArray(aiSession.levelTags)
    ? aiSession.levelTags.filter((t) => STANDARD_LEVEL_TAGS.includes(t))
    : [];
  const levelTags = validLevelTags.length > 0 ? validLevelTags : (ruleFallback?.levelTags || []);
  const aiGradeRange = Array.isArray(aiSession.levelGradeRange)
    && aiSession.levelGradeRange.length === 2
    && aiSession.levelGradeRange.every((n) => typeof n === 'number' && n >= 1 && n <= 18)
    ? aiSession.levelGradeRange
    : null;
  const levelGradeRange = aiGradeRange || ruleFallback?.levelGradeRange || null;

  const lineId = aiSession.lineId || ruleFallback?.contact?.lineId || null;
  const lineUrl = aiSession.lineUrl
    || ruleFallback?.contact?.lineUrl
    || (lineId && !lineId.startsWith('@') ? `https://line.me/ti/p/~${encodeURIComponent(lineId)}` : null);

  const isFull = Boolean(aiSession.isFull);
  const spotsLeft = isFull
    ? 0
    : (typeof aiSession.spotsLeft === 'number' ? aiSession.spotsLeft : (ruleFallback?.spotsLeft ?? null));

  return {
    ...(ruleFallback || {}),
    sessionId: buildSessionId(rawPost.postId, date, startTime, idx),
    postId: rawPost.postId,
    postUrl: rawPost.postUrl || ruleFallback?.postUrl || null,
    groupId: rawPost.groupId || ruleFallback?.groupId || 'default-group',
    authorName: rawPost.authorName || ruleFallback?.authorName || '社團球友',
    postedAt: rawPost.postedAt || ruleFallback?.postedAt,
    capturedAt: rawPost.capturedAt || ruleFallback?.capturedAt,
    textHash: ruleFallback?.textHash || '',

    date,
    dayOfWeek: date ? getDayOfWeekFromIso(date) : null,
    startTime,
    endTime,
    timeSlot: classifyTimeSlot(startTime) || ruleFallback?.timeSlot || null,

    city: '台南市',
    district,
    venueName,
    addressHint: venueInfo?.addressHint || (venueName ? `台南市${district || ''}${venueName}` : ruleFallback?.addressHint || null),

    feeMale,
    feeFemale,
    feeMin,
    feeMax,
    feeText: aiSession.feeText || ruleFallback?.feeText || (feeMin ? `$${feeMin}` : null),

    shuttleBrand: aiSession.shuttleBrand || ruleFallback?.shuttleBrand || null,
    levelTags,
    levelGradeRange,
    levelGradeExplicit: Boolean(ruleFallback?.levelGradeExplicit),
    levelText: aiSession.levelText || ruleFallback?.levelText || (levelTags.length ? levelTags.join('～') : null),

    spotsLeft,
    isFull,
    courtInfo: aiSession.courtInfo || ruleFallback?.courtInfo || null,

    contact: {
      method: lineUrl || lineId ? 'comment_or_line' : (ruleFallback?.contact?.method || 'fb_post'),
      lineId,
      lineUrl,
      note: aiSession.contactNote || ruleFallback?.contact?.note || '請至 FB 原文查看報名方式',
    },

    rawText: rawPost.rawText,
    parseSource: 'gemini',
    parseConfidence: 0.95,
    parseWarnings: date ? [] : ['AI 亦未在貼文中找到確切日期'],
  };
}

/**
 * 呼叫 Gemini API 批次解析貼文。
 * items: [{ rawPost, ruleResult }]
 */
export async function enhanceWithGemini(items, config = {}) {
  const {
    apiKey,
    model = DEFAULT_GEMINI_MODEL,
    batchSize = 6,
    customVenues = [],
    fetchImpl = globalThis.fetch,
    now = new Date(),
  } = config;

  if (!apiKey || !items || items.length === 0) {
    return { enhancedMap: new Map(), errors: [] };
  }

  const enhancedMap = new Map();
  const errors = [];
  const todayIso = getTaiwanDateParts(now).isoDate;

  for (let i = 0; i < items.length; i += batchSize) {
    const batch = items.slice(i, i + batchSize);
    const prompt = buildPrompt(
      batch.map((b) => ({
        postId: b.ruleResult.postId,
        postedAt: b.rawPost.postedAt,
        authorName: b.rawPost.authorName,
        rawText: b.rawPost.rawText,
      })),
      todayIso,
    );

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

    try {
      const response = await fetchImpl(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.1,
            responseMimeType: 'application/json',
          },
        }),
      });

      if (!response.ok) {
        const errText = await response.text().catch(() => '');
        errors.push(`Gemini API HTTP ${response.status}: ${errText.slice(0, 120)}`);
        continue;
      }

      const data = await response.json();
      const rawJson = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!rawJson) {
        errors.push('Gemini 回傳內容為空，已保留規則解析結果');
        continue;
      }

      const parsedArray = JSON.parse(rawJson);
      if (!Array.isArray(parsedArray)) {
        errors.push('Gemini 回傳格式非陣列，已保留規則解析結果');
        continue;
      }

      for (const aiItem of parsedArray) {
        const match = batch.find((b) => b.ruleResult.postId === aiItem.postId);
        if (!match) continue;

        if (aiItem.isPickupGame === false) {
          enhancedMap.set(aiItem.postId, {
            postId: aiItem.postId,
            isPickupGame: false,
            skipReason: 'AI 判定非羽球臨打貼文',
            sessions: [],
            needsAiEnhancement: false,
          });
          continue;
        }

        const aiSessions = Array.isArray(aiItem.sessions) ? aiItem.sessions : [];
        if (aiSessions.length === 0) continue;

        const normalizedSessions = aiSessions.map((s, idx) =>
          normalizeGeminiSession(
            s,
            match.ruleResult.sessions[idx] || match.ruleResult.sessions[0] || null,
            { ...match.rawPost, postId: match.ruleResult.postId },
            idx,
            customVenues,
          ));

        enhancedMap.set(aiItem.postId, {
          postId: aiItem.postId,
          isPickupGame: true,
          skipReason: null,
          sessions: normalizedSessions,
          needsAiEnhancement: false,
        });
      }
    } catch (err) {
      errors.push(`Gemini 解析發生錯誤（已回退規則引擎）：${err.message}`);
    }
  }

  return { enhancedMap, errors };
}
