/**
 * Chrome 擴充功能背景 Service Worker
 *
 * 負責：
 * 1. 讀取與寫入 GitHub Repo 中的 docs/data/games.json（使用 Fine-grained PAT）。
 * 2. 執行雙軌解析引擎（內建規則引擎 + 選配免費 Gemini API）。
 * 3. 提供預覽摘要計算與正式推送同步（含 409 SHA 衝突自動重試一次）。
 */

import { enhanceWithGemini } from '../lib/gemini-parser.js';
import { parseRawPost } from '../lib/rule-parser.js';
import { createEmptyDataset, mergeAndPruneDataset } from '../lib/schema.js';

const DEFAULT_SETTINGS = {
  repo: 'nick0116123/-',
  branch: 'main',
  dataPath: 'docs/data/games.json',
  githubToken: '',
  geminiMode: 'off', // 'off' | 'low_confidence' | 'all'
  geminiApiKey: '',
  maxPosts: 40,
  stopOnKnown: true,
  customVenuesText: '',
};

async function getSettings() {
  const stored = await chrome.storage.local.get('settings');
  return { ...DEFAULT_SETTINGS, ...(stored.settings || {}) };
}

function parseCustomVenues(text) {
  if (!text) return [];
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [name, district, ...rest] = line.split(/[,，]/).map((s) => s.trim());
      if (!name) return null;
      return {
        name,
        district: district || null,
        aliases: [name, ...rest.filter(Boolean)],
      };
    })
    .filter(Boolean);
}

/**
 * UTF-8 安全 Base64 編解碼（支援中文字與 Emoji）
 */
function utf8ToBase64(str) {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToUtf8(b64) {
  const binary = atob(String(b64 || '').replace(/\s+/g, ''));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

function githubHeaders(token) {
  const headers = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (token) {
    headers.Authorization = `Bearer ${token.trim()}`;
  }
  return headers;
}

/**
 * 從 GitHub 讀取目前的 games.json 與其檔案 SHA。
 */
async function fetchExistingDataset(settings) {
  const { repo, branch, dataPath, githubToken } = settings;
  if (!repo || !repo.includes('/')) {
    return { dataset: createEmptyDataset(), sha: null, remoteExists: false };
  }

  const url = `https://api.github.com/repos/${repo}/contents/${dataPath}?ref=${encodeURIComponent(branch)}`;
  const res = await fetch(url, { headers: githubHeaders(githubToken) });

  if (res.status === 404) {
    return { dataset: createEmptyDataset(), sha: null, remoteExists: false };
  }
  if (!res.ok) {
    const errBody = await res.text().catch(() => '');
    throw new Error(`無法讀取 GitHub 資料檔 (HTTP ${res.status}): ${errBody.slice(0, 120)}`);
  }

  const json = await res.json();
  const decoded = base64ToUtf8(json.content || '');
  const dataset = JSON.parse(decoded);
  return { dataset, sha: json.sha || null, remoteExists: true };
}

/**
 * 測試 GitHub Repo 與 Token 連線權限。
 */
async function testGitHubConnection(overrideSettings) {
  const settings = { ...(await getSettings()), ...(overrideSettings || {}) };
  if (!settings.repo || !settings.repo.includes('/')) {
    throw new Error('請填入正確的 Repo 格式（例如 owner/repo）');
  }
  if (!settings.githubToken) {
    throw new Error('請先填入 GitHub Fine-grained Personal Access Token');
  }

  const res = await fetch(`https://api.github.com/repos/${settings.repo}`, {
    headers: githubHeaders(settings.githubToken),
  });
  if (!res.ok) {
    throw new Error(`連線失敗 (HTTP ${res.status})，請確認 Repo 名稱與 Token 權限`);
  }
  const repoInfo = await res.json();
  const canPush = Boolean(repoInfo?.permissions?.push);
  return {
    ok: true,
    fullName: repoInfo.full_name,
    isPrivate: repoInfo.private,
    canPush,
    pagesUrl: `https://${repoInfo.owner.login}.github.io/${repoInfo.name}/`,
  };
}

/**
 * 執行雙軌解析並產生預覽結果（不寫入 GitHub）。
 */
async function parsePostsForPreview({ posts, groupMeta }) {
  const settings = await getSettings();
  const customVenues = parseCustomVenues(settings.customVenuesText);

  let existingDataset = createEmptyDataset();
  let remoteWarning = null;
  try {
    if (settings.repo) {
      const fetched = await fetchExistingDataset(settings);
      existingDataset = fetched.dataset;
    }
  } catch (err) {
    remoteWarning = err.message;
  }

  // 建立既有 postId -> textHash 對照，避免未變動貼文重複消耗 Gemini 額度
  const existingHashByPostId = new Map();
  for (const s of existingDataset.sessions || []) {
    if (s.postId && s.textHash) existingHashByPostId.set(s.postId, s.textHash);
  }

  const ruleItems = posts.map((rawPost) => ({
    rawPost,
    ruleResult: parseRawPost(rawPost, { customVenues }),
  }));

  // 篩選需要送 Gemini 的貼文
  let geminiErrors = [];
  let enhancedMap = new Map();

  if (settings.geminiMode !== 'off' && settings.geminiApiKey) {
    const candidates = ruleItems.filter(({ ruleResult }) => {
      if (!ruleResult.isPickupGame) return false;
      const prevHash = existingHashByPostId.get(ruleResult.postId);
      const currHash = ruleResult.sessions[0]?.textHash;
      if (prevHash && currHash && prevHash === currHash) return false;
      if (settings.geminiMode === 'all') return true;
      return ruleResult.needsAiEnhancement;
    });

    if (candidates.length > 0) {
      const aiRes = await enhanceWithGemini(candidates, {
        apiKey: settings.geminiApiKey.trim(),
        customVenues,
      });
      enhancedMap = aiRes.enhancedMap;
      geminiErrors = aiRes.errors;
    }
  }

  const parsedSessions = [];
  const skippedPosts = [];

  for (const { rawPost, ruleResult } of ruleItems) {
    const finalResult = enhancedMap.get(ruleResult.postId) || ruleResult;
    if (!finalResult.isPickupGame) {
      skippedPosts.push({
        postId: finalResult.postId,
        authorName: rawPost.authorName,
        postUrl: rawPost.postUrl,
        skipReason: finalResult.skipReason,
        snippet: rawPost.rawText.slice(0, 90),
      });
      continue;
    }

    for (const session of finalResult.sessions) {
      parsedSessions.push(session);
    }
  }

  const mergedPreview = mergeAndPruneDataset(existingDataset, parsedSessions, {
    source: groupMeta,
  });

  // 暫存預覽狀態供 Popup 切換分頁或關閉重開後保留
  const previewState = {
    createdAt: new Date().toISOString(),
    groupMeta,
    parsedSessions,
    skippedPosts,
    summary: mergedPreview.summary,
    remoteWarning,
    geminiErrors,
  };
  await chrome.storage.local.set({ lastPreview: previewState });

  return { ok: true, preview: previewState };
}

/**
 * 將使用者在預覽畫面勾選確認的場次合併並推送至 GitHub Repo。
 */
async function pushSessionsToGitHub({ confirmedSessions, groupMeta }) {
  const settings = await getSettings();
  if (!settings.githubToken) {
    throw new Error('尚未設定 GitHub Token，請先至「設定」分頁填入。');
  }
  if (!settings.repo || !settings.repo.includes('/')) {
    throw new Error('尚未設定正確的 GitHub Repo（格式：owner/repo）。');
  }

  const attemptPush = async () => {
    const { dataset: existingDataset, sha } = await fetchExistingDataset(settings);
    const { dataset: nextDataset, summary } = mergeAndPruneDataset(
      existingDataset,
      confirmedSessions,
      { source: groupMeta },
    );

    const contentStr = `${JSON.stringify(nextDataset, null, 2)}\n`;
    const body = {
      message: `chore(data): 同步台南羽球臨打（新增 ${summary.addedCount} / 更新 ${summary.updatedCount} / 共 ${summary.totalSessions} 場）`,
      content: utf8ToBase64(contentStr),
      branch: settings.branch || 'main',
    };
    if (sha) body.sha = sha;

    const url = `https://api.github.com/repos/${settings.repo}/contents/${settings.dataPath}`;
    const res = await fetch(url, {
      method: 'PUT',
      headers: {
        ...githubHeaders(settings.githubToken),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });

    return { res, summary };
  };

  let result = await attemptPush();
  // 若遇 409 SHA 衝突，自動重新拉取最新檔案重試一次
  if (result.res.status === 409) {
    result = await attemptPush();
  }

  if (!result.res.ok) {
    const errText = await result.res.text().catch(() => '');
    throw new Error(`推送至 GitHub 失敗 (HTTP ${result.res.status}): ${errText.slice(0, 160)}`);
  }

  const [owner, repoName] = settings.repo.split('/');
  const pagesUrl = `https://${owner}.github.io/${repoName}/`;

  // 記住本次已同步的 textHash 供下次提早停止捲動
  const knownHashes = Array.from(
    new Set(confirmedSessions.map((s) => s.textHash).filter(Boolean)),
  ).slice(0, 200);
  await chrome.storage.local.set({
    knownHashes,
    lastSyncAt: new Date().toISOString(),
  });

  return {
    ok: true,
    summary: result.summary,
    pagesUrl,
  };
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || !message.type) return false;

  if (message.type === 'GET_SETTINGS') {
    getSettings()
      .then((settings) => sendResponse({ ok: true, settings }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (message.type === 'SAVE_SETTINGS') {
    getSettings()
      .then((curr) => {
        const merged = { ...curr, ...(message.settings || {}) };
        return chrome.storage.local.set({ settings: merged }).then(() => merged);
      })
      .then((settings) => sendResponse({ ok: true, settings }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (message.type === 'TEST_GITHUB') {
    testGitHubConnection(message.settings)
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (message.type === 'PARSE_POSTS') {
    parsePostsForPreview(message)
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (message.type === 'PUSH_SESSIONS') {
    pushSessionsToGitHub(message)
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  return false;
});
