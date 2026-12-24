/**
 * Chrome 擴充功能背景 Service Worker (v1.1.0)
 *
 * 負責：
 * 1. 讀取與寫入 GitHub Repo 中的 docs/data/games.json（使用 Fine-grained PAT）。
 * 2. 執行雙軌解析引擎（內建規則引擎 + 選配免費 Gemini API）。
 * 3. 提供預覽摘要計算與正式推送同步（含 409 SHA 衝突自動重試一次）。
 * 4. 背景定時自動同步（chrome.alarms）：自動於背景開啟非啟用 FB 社團分頁 -> 抓取 -> 解析 -> 推送 -> 自動關閉分頁。
 */

import { enhanceWithGemini } from '../lib/gemini-parser.js';
import { parseRawPost } from '../lib/rule-parser.js';
import { createEmptyDataset, mergeAndPruneDataset } from '../lib/schema.js';

const AUTO_SYNC_ALARM_NAME = 'tainan_badminton_auto_sync';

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
  autoSyncEnabled: false,
  autoSyncIntervalMin: 120,
  autoSyncGroupUrlsText: '',
};

let autoSyncRunning = false;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function getSettings() {
  const stored = await chrome.storage.local.get('settings');
  return { ...DEFAULT_SETTINGS, ...(stored.settings || {}) };
}

function parseGroupUrls(text) {
  return String(text || '')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => /^https:\/\/(?:www|m)\.facebook\.com\/groups\/[^/\s]+/i.test(line));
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
 * 雙軌解析貼文（規則引擎 + 選配 Gemini API）
 */
async function parsePostsWithSettings(posts, settings, existingDataset) {
  const customVenues = parseCustomVenues(settings.customVenuesText);
  const existingHashByPostId = new Map();
  for (const s of existingDataset.sessions || []) {
    if (s.postId && s.textHash) existingHashByPostId.set(s.postId, s.textHash);
  }

  const ruleItems = posts.map((rawPost) => ({
    rawPost,
    ruleResult: parseRawPost(rawPost, { customVenues }),
  }));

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

  return { parsedSessions, skippedPosts, geminiErrors };
}

async function parsePostsForPreview({ posts, groupMeta }) {
  const settings = await getSettings();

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

  const { parsedSessions, skippedPosts, geminiErrors } = await parsePostsWithSettings(
    posts,
    settings,
    existingDataset,
  );

  const mergedPreview = mergeAndPruneDataset(existingDataset, parsedSessions, {
    source: groupMeta,
  });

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

async function pushSessionsToGitHub({ confirmedSessions, groupMeta, sourcesList }) {
  const settings = await getSettings();
  if (!settings.githubToken) {
    throw new Error('尚未設定 GitHub Token，請先至「設定」分頁填入。');
  }
  if (!settings.repo || !settings.repo.includes('/')) {
    throw new Error('尚未設定正確的 GitHub Repo（格式：owner/repo）。');
  }

  const attemptPush = async () => {
    const { dataset: existingDataset, sha } = await fetchExistingDataset(settings);
    let workingDataset = existingDataset;
    const sourcesToApply = Array.isArray(sourcesList) && sourcesList.length > 0
      ? sourcesList
      : (groupMeta ? [groupMeta] : []);

    const { dataset: nextDataset, summary } = mergeAndPruneDataset(
      workingDataset,
      confirmedSessions,
      { source: sourcesToApply[0] || null },
    );

    // 若一次同步多個社團，將其餘來源一併寫入 sources
    for (const extraSource of sourcesToApply.slice(1)) {
      if (!extraSource?.groupId) continue;
      if (!nextDataset.sources.some((s) => s.groupId === extraSource.groupId)) {
        nextDataset.sources.push({
          ...extraSource,
          lastSyncedAt: nextDataset.updatedAt,
        });
      }
    }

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
  if (result.res.status === 409) {
    result = await attemptPush();
  }

  if (!result.res.ok) {
    const errText = await result.res.text().catch(() => '');
    throw new Error(`推送至 GitHub 失敗 (HTTP ${result.res.status}): ${errText.slice(0, 160)}`);
  }

  const [owner, repoName] = settings.repo.split('/');
  const pagesUrl = `https://${owner}.github.io/${repoName}/`;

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

/**
 * 等待背景分頁載入完成（最多等待 timeoutMs）。
 */
function waitForTabComplete(tabId, timeoutMs = 25000) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      chrome.tabs.onUpdated.removeListener(onUpdated);
      resolve();
    };

    const onUpdated = (updatedTabId, changeInfo) => {
      if (updatedTabId === tabId && changeInfo.status === 'complete') {
        finish();
      }
    };

    const timer = setTimeout(finish, timeoutMs);
    chrome.tabs.onUpdated.addListener(onUpdated);

    chrome.tabs.get(tabId).then((tab) => {
      if (tab?.status === 'complete') finish();
    }).catch(finish);
  });
}

/**
 * 開啟單一 FB 社團的非啟用背景分頁，抓取完畢後自動關閉分頁。
 */
async function scrapeGroupInBackgroundTab(groupUrl, options) {
  const tab = await chrome.tabs.create({ url: groupUrl, active: false });
  try {
    await waitForTabComplete(tab.id, 25000);
    // 給 Facebook Comet 前端一點時間渲染初始社團貼文流
    await sleep(3500);

    try {
      await chrome.tabs.sendMessage(tab.id, { type: 'PING_SCRAPER' });
    } catch {
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ['content/fb-scraper.js'],
      });
      await sleep(500);
    }

    const scrapeRes = await chrome.tabs.sendMessage(tab.id, {
      type: 'START_SCRAPE',
      options,
    });
    return scrapeRes;
  } finally {
    try {
      await chrome.tabs.remove(tab.id);
    } catch {
      // 分頁若已被使用者手動關閉則忽略
    }
  }
}

/**
 * 執行一次完整背景自動同步（不需手動開 FB 網頁）。
 */
async function runBackgroundAutoSync(trigger = 'alarm') {
  if (autoSyncRunning) {
    return { ok: false, error: '背景同步已在執行中，請稍候片刻。' };
  }

  const settings = await getSettings();
  const groupUrls = parseGroupUrls(settings.autoSyncGroupUrlsText);
  if (groupUrls.length === 0) {
    const err = '尚未設定自動同步的 FB 社團網址（請至「3. 設定」填入）。';
    await chrome.storage.local.set({
      lastAutoSyncStatus: { at: new Date().toISOString(), ok: false, trigger, message: err },
    });
    return { ok: false, error: err };
  }
  if (!settings.githubToken) {
    const err = '尚未設定 GitHub Token，無法執行背景自動推送。';
    await chrome.storage.local.set({
      lastAutoSyncStatus: { at: new Date().toISOString(), ok: false, trigger, message: err },
    });
    return { ok: false, error: err };
  }

  autoSyncRunning = true;
  try {
    await chrome.action.setBadgeBackgroundColor({ color: '#0f766e' });
    await chrome.action.setBadgeText({ text: '...' });

    const { knownHashes = [] } = await chrome.storage.local.get('knownHashes');
    const { dataset: existingDataset } = await fetchExistingDataset(settings);

    const allPosts = [];
    const collectedSources = [];

    for (const url of groupUrls) {
      const res = await scrapeGroupInBackgroundTab(url, {
        maxPosts: settings.maxPosts || 40,
        stopOnKnown: settings.stopOnKnown !== false,
        knownHashes,
      });
      if (res?.ok && Array.isArray(res.posts) && res.posts.length > 0) {
        allPosts.push(...res.posts);
        if (res.groupMeta) collectedSources.push(res.groupMeta);
      }
    }

    if (allPosts.length === 0) {
      const msg = '背景掃描未擷取到貼文（請確認 Chrome 目前有登入 Facebook）。';
      await chrome.storage.local.set({
        lastAutoSyncStatus: { at: new Date().toISOString(), ok: false, trigger, message: msg },
      });
      await chrome.action.setBadgeBackgroundColor({ color: '#d97706' });
      await chrome.action.setBadgeText({ text: '0' });
      return { ok: false, error: msg };
    }

    const { parsedSessions } = await parsePostsWithSettings(allPosts, settings, existingDataset);
    if (parsedSessions.length === 0) {
      const msg = `背景掃描了 ${allPosts.length} 篇貼文，但皆非羽球臨打貼文。`;
      await chrome.storage.local.set({
        lastAutoSyncStatus: { at: new Date().toISOString(), ok: true, trigger, message: msg },
      });
      await chrome.action.setBadgeText({ text: '' });
      return { ok: true, message: msg };
    }

    const pushRes = await pushSessionsToGitHub({
      confirmedSessions: parsedSessions,
      groupMeta: collectedSources[0] || null,
      sourcesList: collectedSources,
    });

    const s = pushRes.summary;
    const okMsg = `背景同步成功！新增 ${s.addedCount} 場、更新 ${s.updatedCount} 場（線上共 ${s.totalSessions} 場）`;
    await chrome.storage.local.set({
      lastAutoSyncStatus: {
        at: new Date().toISOString(),
        ok: true,
        trigger,
        message: okMsg,
        summary: s,
      },
    });
    await chrome.action.setBadgeBackgroundColor({ color: '#15803d' });
    await chrome.action.setBadgeText({ text: 'OK' });
    setTimeout(() => chrome.action.setBadgeText({ text: '' }).catch(() => {}), 8000);

    return { ok: true, message: okMsg, summary: s, pagesUrl: pushRes.pagesUrl };
  } catch (err) {
    const errMsg = err.message || '背景同步發生錯誤';
    await chrome.storage.local.set({
      lastAutoSyncStatus: { at: new Date().toISOString(), ok: false, trigger, message: errMsg },
    });
    await chrome.action.setBadgeBackgroundColor({ color: '#c53030' });
    await chrome.action.setBadgeText({ text: '!' });
    return { ok: false, error: errMsg };
  } finally {
    autoSyncRunning = false;
  }
}

/**
 * 依設定啟用或停用背景定時鬧鐘。
 */
async function syncAlarmSchedule(settingsOverride) {
  const settings = settingsOverride || (await getSettings());
  await chrome.alarms.clear(AUTO_SYNC_ALARM_NAME);
  const groupUrls = parseGroupUrls(settings.autoSyncGroupUrlsText);
  if (settings.autoSyncEnabled && groupUrls.length > 0 && settings.githubToken) {
    const periodInMinutes = Math.max(30, Number(settings.autoSyncIntervalMin) || 120);
    await chrome.alarms.create(AUTO_SYNC_ALARM_NAME, {
      delayInMinutes: periodInMinutes,
      periodInMinutes,
    });
  }
}

chrome.runtime.onInstalled.addListener(() => {
  syncAlarmSchedule().catch(() => {});
});

chrome.runtime.onStartup.addListener(() => {
  syncAlarmSchedule().catch(() => {});
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === AUTO_SYNC_ALARM_NAME) {
    runBackgroundAutoSync('alarm').catch(() => {});
  }
});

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
      .then(async (settings) => {
        await syncAlarmSchedule(settings);
        sendResponse({ ok: true, settings });
      })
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

  if (message.type === 'RUN_AUTO_SYNC_NOW') {
    runBackgroundAutoSync('manual_bg')
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  return false;
});
