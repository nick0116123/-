/**
 * 資料結構定義、台灣時區（UTC+8）日期運算、去重合併與自動過期清理。
 */

export const SCHEMA_VERSION = 1;
export const DAY_NAMES_ZH = ['日', '一', '二', '三', '四', '五', '六'];

export const STANDARD_LEVEL_TAGS = [
  '歡樂新手',
  '初級',
  '初上',
  '中下',
  '中級',
  '中上以上',
];

/**
 * 輕量同步 FNV-1a 32-bit 雜湊，用於 textHash 與備援 postId（瀏覽器與 Node 共用）。
 */
export function simpleHash(input) {
  const str = String(input || '');
  let hash = 0x811c9dc5;
  for (let i = 0; i < str.length; i += 1) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

/**
 * 取得指定時間在台灣時區（UTC+8）下的 YYYY-MM-DD 與星期幾。
 */
export function getTaiwanDateParts(dateInput = new Date()) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  const valid = Number.isNaN(d.getTime()) ? new Date() : d;
  // 轉成 UTC+8 毫秒後用 UTC getter 讀取，不受執行主機本機時區影響
  const tw = new Date(valid.getTime() + 8 * 60 * 60 * 1000);
  const year = tw.getUTCFullYear();
  const month = tw.getUTCMonth() + 1;
  const day = tw.getUTCDate();
  const dow = tw.getUTCDay();
  const hours = tw.getUTCHours();
  const minutes = tw.getUTCMinutes();
  const isoDate = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return {
    year,
    month,
    day,
    dow,
    dayOfWeek: DAY_NAMES_ZH[dow],
    hours,
    minutes,
    isoDate,
  };
}

/**
 * 格式化台灣時間 ISO 字串（+08:00）
 */
export function formatTaiwanIsoTimestamp(dateInput = new Date()) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  const valid = Number.isNaN(d.getTime()) ? new Date() : d;
  const tw = new Date(valid.getTime() + 8 * 60 * 60 * 1000);
  const pad = (n) => String(n).padStart(2, '0');
  return `${tw.getUTCFullYear()}-${pad(tw.getUTCMonth() + 1)}-${pad(tw.getUTCDate())}T${pad(tw.getUTCHours())}:${pad(tw.getUTCMinutes())}:${pad(tw.getUTCSeconds())}+08:00`;
}

/**
 * 計算 YYYY-MM-DD 加上 deltaDays 天後的 YYYY-MM-DD。
 */
export function addDaysIso(isoDate, deltaDays) {
  const [y, m, d] = isoDate.split('-').map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const pad = (n) => String(n).padStart(2, '0');
  return `${utc.getUTCFullYear()}-${pad(utc.getUTCMonth() + 1)}-${pad(utc.getUTCDate())}`;
}

/**
 * 由 YYYY-MM-DD 取得中文星期（「日」~「六」）。
 */
export function getDayOfWeekFromIso(isoDate) {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return null;
  const [y, m, d] = isoDate.split('-').map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d));
  return DAY_NAMES_ZH[utc.getUTCDay()];
}

/**
 * 從 FB 貼文連結擷取穩定的 postId，若無法擷取則以作者與內文前 80 字產生雜湊備援。
 */
export function derivePostId(postUrl, authorName = '', rawText = '') {
  if (postUrl) {
    const patterns = [
      /\/posts\/(?:pfbid[0-9A-Za-z]+|\d+)/i,
      /\/permalink\/(?:pfbid[0-9A-Za-z]+|\d+)/i,
      /[?&]multi_permalinks=(\d+)/i,
      /[?&]story_fbid=(pfbid[0-9A-Za-z]+|\d+)/i,
      /\/groups\/[^/]+\/(\d{8,})/i,
    ];
    for (const pat of patterns) {
      const m = postUrl.match(pat);
      if (m) {
        const token = m[1] || m[0].split('/').pop();
        if (token) return `fb_${token}`;
      }
    }
  }
  const norm = `${String(authorName).trim()}|${String(rawText).replace(/\s+/g, ' ').trim().slice(0, 80)}`;
  return `hash_${simpleHash(norm)}`;
}

/**
 * 為拆分後的單一場次產生穩定 sessionId。
 */
export function buildSessionId(postId, date, startTime, slotIndex = 0) {
  const datePart = date || 'tbd';
  const timePart = startTime ? startTime.replace(':', '') : `slot${slotIndex}`;
  return `${postId}_${datePart}_${timePart}`;
}

/**
 * 建立空的 games.json 初始結構。
 */
export function createEmptyDataset() {
  return {
    version: SCHEMA_VERSION,
    updatedAt: formatTaiwanIsoTimestamp(),
    sources: [],
    sessions: [],
  };
}

/**
 * 合併既有資料與本次新解析的場次：
 * 1. 以 postId 為單位覆寫更新（確保團主編輯原文「已額滿」或名額變動時同步更新）
 * 2. 自動清理過期場次（date < today - keepPastDays，預設保留 1 天內以容錯跨日）
 * 3. 保留無日期（date === null）但近 7 天內擷取的場次供人工核對
 * 4. 依日期、開始時間升冪排序（無日期放最後）
 */
export function mergeAndPruneDataset(existingDataset, incomingSessions, options = {}) {
  const now = options.now instanceof Date ? options.now : new Date();
  const keepPastDays = typeof options.keepPastDays === 'number' ? options.keepPastDays : 1;
  const sourceInfo = options.source || null;

  const base = existingDataset && Array.isArray(existingDataset.sessions)
    ? existingDataset
    : createEmptyDataset();

  const todayIso = getTaiwanDateParts(now).isoDate;
  const cutoffIso = addDaysIso(todayIso, -keepPastDays);
  const undatedCutoffMs = now.getTime() - 7 * 24 * 60 * 60 * 1000;

  const incomingPostIds = new Set();
  for (const s of incomingSessions) {
    if (s && s.postId) incomingPostIds.add(s.postId);
  }

  const existingPostIds = new Set(base.sessions.map((s) => s.postId));
  let addedCount = 0;
  let updatedCount = 0;
  let prunedCount = 0;

  // 統計新增與更新（以場次為單位）
  for (const s of incomingSessions) {
    if (existingPostIds.has(s.postId)) {
      updatedCount += 1;
    } else {
      addedCount += 1;
    }
  }

  const hasRealIncoming = incomingSessions.some(
    (s) => s && s.groupId !== 'sample-tainan-badminton',
  );

  // 先保留既有但未在本次被覆寫的場次（有真實資料進來時自動清掉預設範例資料）
  const keptExisting = base.sessions.filter((s) => {
    if (hasRealIncoming && s.groupId === 'sample-tainan-badminton') return false;
    return !incomingPostIds.has(s.postId);
  });
  const combined = [...keptExisting, ...incomingSessions];

  // 去重（避免同一次抓取內產生重複 sessionId）並過濾過期資料
  const bySessionId = new Map();
  for (const session of combined) {
    if (!session || !session.sessionId) continue;

    if (session.date) {
      if (session.date < cutoffIso) {
        prunedCount += 1;
        continue;
      }
    } else if (session.capturedAt) {
      const capMs = Date.parse(session.capturedAt);
      if (!Number.isNaN(capMs) && capMs < undatedCutoffMs) {
        prunedCount += 1;
        continue;
      }
    }

    bySessionId.set(session.sessionId, session);
  }

  const sortedSessions = Array.from(bySessionId.values()).sort((a, b) => {
    if (a.date && !b.date) return -1;
    if (!a.date && b.date) return 1;
    if (a.date !== b.date) return (a.date || '').localeCompare(b.date || '');
    const ta = a.startTime || '99:99';
    const tb = b.startTime || '99:99';
    if (ta !== tb) return ta.localeCompare(tb);
    return (a.venueName || '').localeCompare(b.venueName || '', 'zh-Hant');
  });

  // 合併來源社團清單
  const sourcesMap = new Map();
  for (const src of base.sources || []) {
    if (!src || !src.groupId) continue;
    if (hasRealIncoming && src.groupId === 'sample-tainan-badminton') continue;
    sourcesMap.set(src.groupId, src);
  }
  if (sourceInfo && sourceInfo.groupId) {
    sourcesMap.set(sourceInfo.groupId, {
      ...sourcesMap.get(sourceInfo.groupId),
      ...sourceInfo,
      lastSyncedAt: formatTaiwanIsoTimestamp(now),
    });
  }

  return {
    dataset: {
      version: SCHEMA_VERSION,
      updatedAt: formatTaiwanIsoTimestamp(now),
      sources: Array.from(sourcesMap.values()),
      sessions: sortedSessions,
    },
    summary: {
      addedCount,
      updatedCount,
      prunedCount,
      totalSessions: sortedSessions.length,
    },
  };
}
