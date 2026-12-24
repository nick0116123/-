/**
 * GitHub Actions 雲端自動抓取與同步腳本（零外部依賴，Node 22 原生執行）
 *
 * 透過 Apify 官方 Facebook Groups Scraper（每月免費額度）抓取公開 FB 社團貼文，
 * 再以專案共用的雙軌解析引擎（規則引擎 + 選配 Gemini API）寫入 docs/data/games.json。
 *
 * 環境變數：
 * - APIFY_TOKEN（必填，未設定時安全略過不報錯）
 * - FB_GROUP_URLS（必填，可填多個公開社團網址，以換行或逗號分隔）
 * - MAX_POSTS（選填，每個社團抓取上限，預設 30）
 * - GEMINI_API_KEY（選填，填入即自動補強低信心貼文）
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { enhanceWithGemini } from '../shared/gemini-parser.js';
import { parseRawPost } from '../shared/rule-parser.js';
import {
  createEmptyDataset,
  formatTaiwanIsoTimestamp,
  mergeAndPruneDataset,
} from '../shared/schema.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');
const dataFilePath = join(rootDir, 'docs', 'data', 'games.json');

const APIFY_TOKEN = (process.env.APIFY_TOKEN || '').trim();
const FB_GROUP_URLS_RAW = (process.env.FB_GROUP_URLS || '').trim();
const MAX_POSTS = Math.min(Math.max(Number(process.env.MAX_POSTS) || 30, 5), 100);
const GEMINI_API_KEY = (process.env.GEMINI_API_KEY || '').trim();

function parseGroupUrls(raw) {
  return raw
    .split(/[\n,]+/)
    .map((s) => s.trim())
    .filter((s) => /^https:\/\/(?:www|m)\.facebook\.com\/groups\/[^/\s]+/i.test(s));
}

function extractGroupId(url) {
  const m = String(url || '').match(/facebook\.com\/groups\/([^/?#]+)/i);
  return m ? m[1] : 'cloud-fb-group';
}

function normalizeApifyItem(item, fallbackGroupUrl) {
  const rawText = String(item.text || item.message || item.postText || '').trim();
  if (!rawText || rawText.length < 10) return null;

  const postUrl = item.url || item.topLevelUrl || item.facebookUrl || fallbackGroupUrl;
  const groupUrl = item.facebookUrl || fallbackGroupUrl;
  const groupId = extractGroupId(groupUrl);
  const authorName = item.user?.name || item.authorName || item.pageName || '社團球友';
  const postedAt = item.time
    ? formatTaiwanIsoTimestamp(new Date(item.time))
    : formatTaiwanIsoTimestamp(new Date());

  return {
    postUrl,
    groupId,
    authorName,
    postedAt,
    capturedAt: formatTaiwanIsoTimestamp(new Date()),
    rawText,
  };
}

async function fetchFromApify(groupUrls) {
  const endpoint = `https://api.apify.com/v2/acts/apify~facebook-groups-scraper/run-sync-get-dataset-items?token=${encodeURIComponent(APIFY_TOKEN)}&timeout=240`;

  const payload = {
    startUrls: groupUrls.map((url) => ({ url })),
    resultsLimit: MAX_POSTS * groupUrls.length,
    viewOption: 'CHRONOLOGICAL',
  };

  console.log(`開始透過 Apify 抓取 ${groupUrls.length} 個公開社團（上限 ${payload.resultsLimit} 篇）...`);
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Apify API 呼叫失敗 (HTTP ${res.status}): ${errText.slice(0, 200)}`);
  }

  const items = await res.json();
  if (!Array.isArray(items)) {
    throw new Error('Apify 回傳格式非陣列');
  }
  return items;
}

async function main() {
  const groupUrls = parseGroupUrls(FB_GROUP_URLS_RAW);

  if (!APIFY_TOKEN || groupUrls.length === 0) {
    console.log('未設定 APIFY_TOKEN 或 FB_GROUP_URLS Secret，略過本次雲端同步（如要啟用請參考 README.md）。');
    return;
  }

  const existingDataset = existsSync(dataFilePath)
    ? JSON.parse(readFileSync(dataFilePath, 'utf8'))
    : createEmptyDataset();

  const existingHashByPostId = new Map();
  for (const s of existingDataset.sessions || []) {
    if (s.postId && s.textHash) existingHashByPostId.set(s.postId, s.textHash);
  }

  const rawItems = await fetchFromApify(groupUrls);
  console.log(`Apify 回傳 ${rawItems.length} 筆原始貼文`);

  const normalizedPosts = rawItems
    .map((item) => normalizeApifyItem(item, groupUrls[0]))
    .filter(Boolean);

  const ruleItems = normalizedPosts.map((rawPost) => ({
    rawPost,
    ruleResult: parseRawPost(rawPost),
  }));

  let enhancedMap = new Map();
  if (GEMINI_API_KEY) {
    const candidates = ruleItems.filter(({ ruleResult }) => {
      if (!ruleResult.isPickupGame) return false;
      const prevHash = existingHashByPostId.get(ruleResult.postId);
      const currHash = ruleResult.sessions[0]?.textHash;
      if (prevHash && currHash && prevHash === currHash) return false;
      return ruleResult.needsAiEnhancement;
    });

    if (candidates.length > 0) {
      console.log(`呼叫 Gemini 補強 ${candidates.length} 篇複雜／低信心貼文...`);
      const aiRes = await enhanceWithGemini(candidates, { apiKey: GEMINI_API_KEY });
      enhancedMap = aiRes.enhancedMap;
      if (aiRes.errors.length > 0) {
        console.warn('Gemini 提醒：', aiRes.errors.join(' | '));
      }
    }
  }

  const parsedSessions = [];
  for (const { ruleResult } of ruleItems) {
    const finalResult = enhancedMap.get(ruleResult.postId) || ruleResult;
    if (!finalResult.isPickupGame) continue;
    parsedSessions.push(...finalResult.sessions);
  }

  console.log(`解析出 ${parsedSessions.length} 個有效臨打場次`);
  if (parsedSessions.length === 0) {
    console.log('本次未解析出有效臨打場次，保留原資料不異動。');
    return;
  }

  const primarySource = {
    groupId: extractGroupId(groupUrls[0]),
    groupName: '台南羽球臨打（雲端自動同步）',
    groupUrl: groupUrls[0],
  };

  const { dataset: nextDataset, summary } = mergeAndPruneDataset(
    existingDataset,
    parsedSessions,
    { source: primarySource },
  );

  writeFileSync(dataFilePath, `${JSON.stringify(nextDataset, null, 2)}\n`, 'utf8');
  console.log(
    `同步完成！新增 ${summary.addedCount} 場、更新 ${summary.updatedCount} 場、清理過期 ${summary.prunedCount} 場，目前共 ${summary.totalSessions} 場。`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
