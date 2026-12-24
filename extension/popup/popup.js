/**
 * Chrome 擴充功能 Popup 控制邏輯
 */

const state = {
  activeTabId: null,
  isFbGroupPage: false,
  groupMeta: null,
  settings: null,
  preview: null,
  selectedIndices: new Set(),
};

const els = {
  tabs: document.querySelectorAll('.tab'),
  panels: document.querySelectorAll('.panel'),
  previewCountBadge: document.getElementById('previewCountBadge'),
  lastSyncText: document.getElementById('lastSyncText'),
  openPwaLink: document.getElementById('openPwaLink'),

  // Capture tab
  tabStatusDot: document.getElementById('tabStatusDot'),
  tabStatusTitle: document.getElementById('tabStatusTitle'),
  tabStatusDesc: document.getElementById('tabStatusDesc'),
  maxPostsInput: document.getElementById('maxPostsInput'),
  stopOnKnownInput: document.getElementById('stopOnKnownInput'),
  startScrapeBtn: document.getElementById('startScrapeBtn'),
  runBgSyncBtn: document.getElementById('runBgSyncBtn'),
  stopScrapeBtn: document.getElementById('stopScrapeBtn'),
  autoSyncStatusNotice: document.getElementById('autoSyncStatusNotice'),
  progressBox: document.getElementById('progressBox'),
  progressFill: document.getElementById('progressFill'),
  progressText: document.getElementById('progressText'),
  captureNotice: document.getElementById('captureNotice'),
  manualPostText: document.getElementById('manualPostText'),
  manualPostUrl: document.getElementById('manualPostUrl'),
  parseManualBtn: document.getElementById('parseManualBtn'),

  // Preview tab
  previewEmpty: document.getElementById('previewEmpty'),
  previewContent: document.getElementById('previewContent'),
  statAdded: document.getElementById('statAdded'),
  statUpdated: document.getElementById('statUpdated'),
  statPruned: document.getElementById('statPruned'),
  statSkipped: document.getElementById('statSkipped'),
  previewWarning: document.getElementById('previewWarning'),
  toggleAllSessions: document.getElementById('toggleAllSessions'),
  selectedCount: document.getElementById('selectedCount'),
  totalParsedCount: document.getElementById('totalParsedCount'),
  pushGithubBtn: document.getElementById('pushGithubBtn'),
  previewSessionList: document.getElementById('previewSessionList'),
  skippedBox: document.getElementById('skippedBox'),
  skippedListCount: document.getElementById('skippedListCount'),
  skippedList: document.getElementById('skippedList'),
  pushNotice: document.getElementById('pushNotice'),

  // Settings tab
  settingsForm: document.getElementById('settingsForm'),
  settingRepo: document.getElementById('settingRepo'),
  settingBranch: document.getElementById('settingBranch'),
  settingDataPath: document.getElementById('settingDataPath'),
  settingGithubToken: document.getElementById('settingGithubToken'),
  testGithubBtn: document.getElementById('testGithubBtn'),
  testGithubStatus: document.getElementById('testGithubStatus'),
  settingGeminiMode: document.getElementById('settingGeminiMode'),
  settingGeminiKey: document.getElementById('settingGeminiKey'),
  settingAutoSyncEnabled: document.getElementById('settingAutoSyncEnabled'),
  settingAutoSyncUrls: document.getElementById('settingAutoSyncUrls'),
  settingAutoSyncInterval: document.getElementById('settingAutoSyncInterval'),
  useCurrentGroupUrlBtn: document.getElementById('useCurrentGroupUrlBtn'),
  settingCustomVenues: document.getElementById('settingCustomVenues'),
  settingsNotice: document.getElementById('settingsNotice'),
};

function showNotice(el, message, kind = '') {
  el.textContent = message;
  el.className = `notice${kind ? ` ${kind}` : ''}`;
  el.classList.remove('hidden');
}

function hideNotice(el) {
  el.classList.add('hidden');
}

function switchTab(tabName) {
  els.tabs.forEach((btn) => {
    const active = btn.dataset.tab === tabName;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
  });
  els.panels.forEach((panel) => {
    panel.classList.toggle('active', panel.id === `panel-${tabName}`);
  });
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function updatePwaLink() {
  const repo = state.settings?.repo || 'nick0116123/-';
  if (repo.includes('/')) {
    const [owner, name] = repo.split('/');
    els.openPwaLink.href = `https://${owner}.github.io/${name}/`;
    els.openPwaLink.classList.remove('hidden');
  } else {
    els.openPwaLink.classList.add('hidden');
  }
}

async function detectActiveTab() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !tab.id) return;
    state.activeTabId = tab.id;
    const url = tab.url || '';
    const isFbGroup = /^https:\/\/(?:www|m)\.facebook\.com\/groups\/[^/?#]+/i.test(url);
    state.isFbGroupPage = isFbGroup;
    state.activeTabUrl = url.split('?')[0];

    if (isFbGroup) {
      els.tabStatusDot.className = 'status-dot ready';
      els.tabStatusTitle.textContent = tab.title?.replace(/\s*\|\s*Facebook.*$/i, '') || 'FB 社團頁面就緒';
      els.tabStatusDesc.textContent = state.activeTabUrl;
      els.startScrapeBtn.disabled = false;
    } else {
      els.tabStatusDot.className = 'status-dot warn';
      els.tabStatusTitle.textContent = '目前不在 FB 社團頁面';
      els.tabStatusDesc.textContent = '免開 FB 網頁可直接點「⚡ 背景一鍵同步」，或至「3. 設定」開啟定時自動同步';
      els.startScrapeBtn.disabled = true;
    }
  } catch (err) {
    els.tabStatusTitle.textContent = '無法偵測分頁';
    els.tabStatusDesc.textContent = err.message;
  }
}

async function loadInitialState() {
  const res = await chrome.runtime.sendMessage({ type: 'GET_SETTINGS' });
  if (res?.ok) {
    state.settings = res.settings;
    els.maxPostsInput.value = state.settings.maxPosts || 40;
    els.stopOnKnownInput.checked = state.settings.stopOnKnown !== false;
    els.settingRepo.value = state.settings.repo || '';
    els.settingBranch.value = state.settings.branch || 'main';
    els.settingDataPath.value = state.settings.dataPath || 'docs/data/games.json';
    els.settingGithubToken.value = state.settings.githubToken || '';
    els.settingGeminiMode.value = state.settings.geminiMode || 'off';
    els.settingGeminiKey.value = state.settings.geminiApiKey || '';
    els.settingAutoSyncEnabled.checked = Boolean(state.settings.autoSyncEnabled);
    els.settingAutoSyncUrls.value = state.settings.autoSyncGroupUrlsText || '';
    els.settingAutoSyncInterval.value = String(state.settings.autoSyncIntervalMin || 120);
    els.settingCustomVenues.value = state.settings.customVenuesText || '';
    updatePwaLink();
  }

  const stored = await chrome.storage.local.get(['lastSyncAt', 'lastPreview', 'lastAutoSyncStatus']);
  if (stored.lastSyncAt) {
    const dt = new Date(stored.lastSyncAt);
    els.lastSyncText.textContent = `上次同步：${dt.toLocaleString('zh-TW', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}`;
  }
  if (stored.lastAutoSyncStatus) {
    const st = stored.lastAutoSyncStatus;
    const t = new Date(st.at).toLocaleString('zh-TW', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    showNotice(els.autoSyncStatusNotice, `最近背景同步 (${t})：${st.message}`, st.ok ? 'ok' : 'warning');
  } else if (state.settings?.autoSyncEnabled) {
    const hrs = Math.round((state.settings.autoSyncIntervalMin || 120) / 60);
    showNotice(els.autoSyncStatusNotice, `已啟用背景自動同步（每 ${hrs} 小時自動抓並推上 GitHub）。`);
  }
  if (stored.lastPreview && Array.isArray(stored.lastPreview.parsedSessions)) {
    renderPreview(stored.lastPreview);
  }
}

function updateSelectedCounter() {
  const total = state.preview?.parsedSessions?.length || 0;
  els.selectedCount.textContent = String(state.selectedIndices.size);
  els.totalParsedCount.textContent = String(total);
  els.pushGithubBtn.disabled = state.selectedIndices.size === 0;
  els.toggleAllSessions.checked = total > 0 && state.selectedIndices.size === total;
}

function renderPreview(preview) {
  state.preview = preview;
  const sessions = preview.parsedSessions || [];
  state.selectedIndices = new Set(sessions.map((_, i) => i));

  if (sessions.length === 0 && (preview.skippedPosts || []).length === 0) {
    els.previewEmpty.classList.remove('hidden');
    els.previewContent.classList.add('hidden');
    els.previewCountBadge.classList.add('hidden');
    return;
  }

  els.previewEmpty.classList.add('hidden');
  els.previewContent.classList.remove('hidden');
  els.previewCountBadge.textContent = String(sessions.length);
  els.previewCountBadge.classList.remove('hidden');

  els.statAdded.textContent = String(preview.summary?.addedCount ?? sessions.length);
  els.statUpdated.textContent = String(preview.summary?.updatedCount ?? 0);
  els.statPruned.textContent = String(preview.summary?.prunedCount ?? 0);
  els.statSkipped.textContent = String((preview.skippedPosts || []).length);

  const warnings = [];
  if (preview.remoteWarning) warnings.push(`讀取遠端資料提醒：${preview.remoteWarning}`);
  if (preview.geminiErrors?.length) warnings.push(`Gemini 提醒：${preview.geminiErrors[0]}`);
  if (warnings.length > 0) {
    showNotice(els.previewWarning, warnings.join(' ｜ '), 'warning');
  } else {
    hideNotice(els.previewWarning);
  }

  els.previewSessionList.innerHTML = '';
  sessions.forEach((s, idx) => {
    const lowConf = s.parseConfidence < 0.75;
    const item = document.createElement('div');
    item.className = `preview-item${lowConf ? ' low-conf' : ''}`;

    const dateLabel = s.date ? `${s.date.slice(5)} (${s.dayOfWeek || ''})` : '日期待確認';
    const timeLabel = s.startTime ? `${s.startTime}${s.endTime ? `-${s.endTime}` : ''}` : '時間待確認';
    const districtLabel = s.district ? `[${s.district}] ` : '';
    const venueLabel = s.venueName || '未辨識球館';
    const feeLabel = s.feeText || '費用未標';
    const levelLabel = s.levelText || (s.levelTags?.length ? s.levelTags.join('/') : '程度未標');

    const statusBadge = s.isFull
      ? '<span class="pill full">已額滿</span>'
      : s.spotsLeft !== null
        ? `<span class="pill open">缺 ${s.spotsLeft} 位</span>`
        : '<span class="pill">未標缺額</span>';

    const aiBadge = s.parseSource === 'gemini' ? '<span class="pill ai">AI</span>' : '';
    const warnBadge = lowConf ? `<span class="pill warn">需核對</span>` : '';

    item.innerHTML = `
      <input type="checkbox" data-idx="${idx}" checked />
      <div class="preview-meta">
        <div class="preview-top">
          <span class="preview-time">${escapeHtml(dateLabel)} ${escapeHtml(timeLabel)}</span>
          <span>${aiBadge} ${warnBadge} ${statusBadge}</span>
        </div>
        <div class="preview-venue">${escapeHtml(districtLabel)}${escapeHtml(venueLabel)}</div>
        <div class="preview-sub">${escapeHtml(feeLabel)} ・ ${escapeHtml(levelLabel)} ・ ${escapeHtml(s.authorName)}</div>
        <div class="preview-quick-actions">
          <button type="button" class="mini-btn" data-toggle-full="${idx}">
            ${s.isFull ? '改為尚有缺額' : '標記已額滿'}
          </button>
          ${s.parseWarnings?.length ? `<span class="preview-sub">⚠ ${escapeHtml(s.parseWarnings.join('、'))}</span>` : ''}
        </div>
      </div>
    `;

    els.previewSessionList.appendChild(item);
  });

  // 已過濾清單
  const skipped = preview.skippedPosts || [];
  if (skipped.length > 0) {
    els.skippedBox.classList.remove('hidden');
    els.skippedListCount.textContent = String(skipped.length);
    els.skippedList.innerHTML = skipped
      .map(
        (p) => `
        <div class="skipped-item">
          <strong>${escapeHtml(p.authorName)}</strong>（${escapeHtml(p.skipReason)}）<br/>
          ${escapeHtml(p.snippet)}...
        </div>`,
      )
      .join('');
  } else {
    els.skippedBox.classList.add('hidden');
  }

  updateSelectedCounter();
}

async function ensureContentScript(tabId) {
  try {
    const ping = await chrome.tabs.sendMessage(tabId, { type: 'PING_SCRAPER' });
    if (ping?.ok) return;
  } catch {
    // 頁面在安裝擴充前已開啟，手動注入一次
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['content/fb-scraper.js'],
    });
  }
}

async function runParseAndPreview(posts, groupMeta) {
  els.progressBox.classList.remove('hidden');
  els.progressFill.style.width = '100%';
  els.progressText.textContent = `正在解析 ${posts.length} 篇貼文並比對遠端資料...`;

  const parseRes = await chrome.runtime.sendMessage({
    type: 'PARSE_POSTS',
    posts,
    groupMeta,
  });

  els.progressBox.classList.add('hidden');

  if (!parseRes?.ok) {
    showNotice(els.captureNotice, `解析失敗：${parseRes?.error || '未知錯誤'}`, 'error');
    return;
  }

  hideNotice(els.captureNotice);
  renderPreview(parseRes.preview);
  switchTab('preview');
}

// 監聽 Content Script 即時進度回報
chrome.runtime.onMessage.addListener((msg) => {
  if (msg?.type === 'SCRAPE_PROGRESS') {
    const pct = Math.min(100, Math.round((msg.collectedCount / Math.max(1, msg.maxPosts)) * 100));
    els.progressBox.classList.remove('hidden');
    els.progressFill.style.width = `${pct}%`;
    els.progressText.textContent = msg.message || `已收集 ${msg.collectedCount} 篇...`;
  }
});

// 切換分頁
els.tabs.forEach((btn) => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

// 開始抓取
els.startScrapeBtn.addEventListener('click', async () => {
  if (!state.activeTabId || !state.isFbGroupPage) return;
  hideNotice(els.captureNotice);
  hideNotice(els.pushNotice);

  const maxPosts = Number(els.maxPostsInput.value) || 40;
  const stopOnKnown = els.stopOnKnownInput.checked;

  await chrome.runtime.sendMessage({
    type: 'SAVE_SETTINGS',
    settings: { maxPosts, stopOnKnown },
  });

  const { knownHashes = [] } = await chrome.storage.local.get('knownHashes');

  els.startScrapeBtn.disabled = true;
  els.stopScrapeBtn.classList.remove('hidden');
  els.progressBox.classList.remove('hidden');
  els.progressFill.style.width = '5%';
  els.progressText.textContent = '連線至 FB 社團分頁中...';

  try {
    await ensureContentScript(state.activeTabId);
    const scrapeRes = await chrome.tabs.sendMessage(state.activeTabId, {
      type: 'START_SCRAPE',
      options: { maxPosts, stopOnKnown, knownHashes },
    });

    if (!scrapeRes?.ok) {
      throw new Error(scrapeRes?.error || '抓取未成功');
    }

    if (!scrapeRes.posts || scrapeRes.posts.length === 0) {
      const diag = scrapeRes.diagnostics
        ? `（診斷：feed=${scrapeRes.diagnostics.feeds}, children=${scrapeRes.diagnostics.feedChildren}, msg=${scrapeRes.diagnostics.msgNodes}, pos=${scrapeRes.diagnostics.posinsets}, art=${scrapeRes.diagnostics.articles}）`
        : '';
      showNotice(
        els.captureNotice,
        `未在畫面中擷取到貼文，請確認已登入 FB 且停留在「討論區」貼文頁。${diag}`,
        'warning',
      );
      els.progressBox.classList.add('hidden');
      return;
    }

    await runParseAndPreview(scrapeRes.posts, scrapeRes.groupMeta);
  } catch (err) {
    showNotice(els.captureNotice, `抓取發生錯誤：${err.message}`, 'error');
    els.progressBox.classList.add('hidden');
  } finally {
    els.startScrapeBtn.disabled = !state.isFbGroupPage;
    els.stopScrapeBtn.classList.add('hidden');
  }
});

// 停止抓取
els.stopScrapeBtn.addEventListener('click', async () => {
  if (!state.activeTabId) return;
  els.progressText.textContent = '正在停止並整理目前已收集的貼文...';
  try {
    await chrome.tabs.sendMessage(state.activeTabId, { type: 'STOP_SCRAPE' });
  } catch {
    // 忽略
  }
});

// 手動貼上測試解析
els.parseManualBtn.addEventListener('click', async () => {
  const raw = els.manualPostText.value.trim();
  if (!raw) {
    showNotice(els.captureNotice, '請先貼上至少一篇 FB 貼文內容。', 'warning');
    return;
  }

  const postUrl = els.manualPostUrl.value.trim() || 'https://www.facebook.com/groups/manual-import/';
  const blocks = raw.split(/\n-{3,}\n/).map((b) => b.trim()).filter(Boolean);
  const nowIso = new Date().toISOString();
  const posts = blocks.map((text, idx) => ({
    postUrl: blocks.length === 1 ? postUrl : `${postUrl}#manual-${idx + 1}`,
    groupId: 'manual-import',
    authorName: '手動匯入貼文',
    postedAt: nowIso,
    capturedAt: nowIso,
    rawText: text,
  }));

  await runParseAndPreview(posts, {
    groupId: 'manual-import',
    groupName: '手動匯入測試',
    groupUrl: postUrl,
  });
});

// 預覽列表勾選與快速切換額滿
els.previewSessionList.addEventListener('change', (e) => {
  if (e.target.matches('input[type="checkbox"][data-idx]')) {
    const idx = Number(e.target.dataset.idx);
    if (e.target.checked) state.selectedIndices.add(idx);
    else state.selectedIndices.delete(idx);
    updateSelectedCounter();
  }
});

els.previewSessionList.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-toggle-full]');
  if (!btn || !state.preview) return;
  const idx = Number(btn.dataset.toggleFull);
  const session = state.preview.parsedSessions[idx];
  if (!session) return;
  session.isFull = !session.isFull;
  session.spotsLeft = session.isFull ? 0 : (session.spotsLeft || 1);
  renderPreview(state.preview);
});

els.toggleAllSessions.addEventListener('change', (e) => {
  const checked = e.target.checked;
  const checkboxes = els.previewSessionList.querySelectorAll('input[type="checkbox"][data-idx]');
  state.selectedIndices.clear();
  checkboxes.forEach((cb) => {
    cb.checked = checked;
    if (checked) state.selectedIndices.add(Number(cb.dataset.idx));
  });
  updateSelectedCounter();
});

// 推送至 GitHub
els.pushGithubBtn.addEventListener('click', async () => {
  if (!state.preview) return;
  const confirmedSessions = state.preview.parsedSessions.filter((_, idx) =>
    state.selectedIndices.has(idx),
  );
  if (confirmedSessions.length === 0) return;

  els.pushGithubBtn.disabled = true;
  els.pushGithubBtn.textContent = '推送中...';
  hideNotice(els.pushNotice);

  try {
    const res = await chrome.runtime.sendMessage({
      type: 'PUSH_SESSIONS',
      confirmedSessions,
      groupMeta: state.preview.groupMeta,
    });

    if (!res?.ok) {
      throw new Error(res?.error || '推送失敗');
    }

    const s = res.summary;
    showNotice(
      els.pushNotice,
      `同步成功！新增 ${s.addedCount} 場、更新 ${s.updatedCount} 場、清理過期 ${s.prunedCount} 場，目前線上共 ${s.totalSessions} 場。約 30–60 秒後手機網頁即生效。`,
      'ok',
    );
    els.lastSyncText.textContent = '剛剛同步完成';
    if (res.pagesUrl) {
      els.openPwaLink.href = res.pagesUrl;
    }
  } catch (err) {
    showNotice(els.pushNotice, err.message, 'error');
  } finally {
    els.pushGithubBtn.disabled = false;
    els.pushGithubBtn.textContent = '確認推送至 GitHub';
  }
});

// 背景一鍵自動同步（免手動開啟 FB 社團分頁）
els.runBgSyncBtn.addEventListener('click', async () => {
  hideNotice(els.captureNotice);
  els.runBgSyncBtn.disabled = true;
  els.runBgSyncBtn.textContent = '背景同步中（可放心關閉小視窗）...';
  showNotice(els.autoSyncStatusNotice, '正在背景開啟社團分頁抓取並推送，完成後會自動關閉分頁...');

  try {
    const res = await chrome.runtime.sendMessage({ type: 'RUN_AUTO_SYNC_NOW' });
    if (!res?.ok) {
      showNotice(els.autoSyncStatusNotice, res?.error || '背景同步未成功', 'error');
    } else {
      showNotice(els.autoSyncStatusNotice, res.message || '背景同步成功！', 'ok');
      els.lastSyncText.textContent = '剛剛背景同步完成';
      if (res.pagesUrl) els.openPwaLink.href = res.pagesUrl;
    }
  } catch (err) {
    showNotice(els.autoSyncStatusNotice, err.message, 'error');
  } finally {
    els.runBgSyncBtn.disabled = false;
    els.runBgSyncBtn.textContent = '⚡ 背景一鍵同步（免開 FB 網頁）';
  }
});

// 帶入目前分頁的 FB 社團網址
els.useCurrentGroupUrlBtn.addEventListener('click', () => {
  if (!state.isFbGroupPage || !state.activeTabUrl) {
    showNotice(els.settingsNotice, '目前分頁不是 Facebook 社團頁面，請先切換到社團分頁再點一次。', 'warning');
    return;
  }
  const existing = els.settingAutoSyncUrls.value
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
  if (!existing.includes(state.activeTabUrl)) {
    existing.push(state.activeTabUrl);
    els.settingAutoSyncUrls.value = existing.join('\n');
  }
  showNotice(els.settingsNotice, `已帶入：${state.activeTabUrl}（記得按最下方「儲存設定」）`, 'ok');
});

// 儲存設定
els.settingsForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const nextSettings = {
    repo: els.settingRepo.value.trim(),
    branch: els.settingBranch.value.trim() || 'main',
    dataPath: els.settingDataPath.value.trim() || 'docs/data/games.json',
    githubToken: els.settingGithubToken.value.trim(),
    geminiMode: els.settingGeminiMode.value,
    geminiApiKey: els.settingGeminiKey.value.trim(),
    autoSyncEnabled: els.settingAutoSyncEnabled.checked,
    autoSyncGroupUrlsText: els.settingAutoSyncUrls.value.trim(),
    autoSyncIntervalMin: Number(els.settingAutoSyncInterval.value) || 120,
    customVenuesText: els.settingCustomVenues.value,
  };

  const res = await chrome.runtime.sendMessage({
    type: 'SAVE_SETTINGS',
    settings: nextSettings,
  });

  if (res?.ok) {
    state.settings = res.settings;
    updatePwaLink();
    const autoMsg = nextSettings.autoSyncEnabled && nextSettings.autoSyncGroupUrlsText
      ? `（已開啟每 ${Math.round(nextSettings.autoSyncIntervalMin / 60)} 小時背景自動同步）`
      : '';
    showNotice(els.settingsNotice, `設定已儲存在本機瀏覽器。${autoMsg}`, 'ok');
  } else {
    showNotice(els.settingsNotice, `儲存失敗：${res?.error || ''}`, 'error');
  }
});

// 測試 GitHub 連線
els.testGithubBtn.addEventListener('click', async () => {
  els.testGithubStatus.textContent = '測試中...';
  const res = await chrome.runtime.sendMessage({
    type: 'TEST_GITHUB',
    settings: {
      repo: els.settingRepo.value.trim(),
      githubToken: els.settingGithubToken.value.trim(),
    },
  });

  if (res?.ok) {
    els.testGithubStatus.textContent = res.canPush
      ? `✓ 連線成功（可寫入 ${res.fullName}）`
      : `⚠ 已連線但無寫入權限，請開啟 Contents: Read & Write`;
  } else {
    els.testGithubStatus.textContent = `✗ ${res?.error || '連線失敗'}`;
  }
});

await loadInitialState();
await detectActiveTab();
