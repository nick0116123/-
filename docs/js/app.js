/**
 * 台南羽球臨打快查 — 手機版 PWA 主應用程式
 */

import { buildGoogleCalendarUrl, buildGoogleMapsUrl, copyToClipboard } from './actions.js';
import {
  loadDefaultFilters,
  loadFavorites,
  loadHiddenAuthors,
  loadRegistered,
  saveDefaultFilters,
  saveFavorites,
  saveHiddenAuthors,
  saveRegistered,
} from './storage.js';

const TAINAN_DISTRICT_ORDER = [
  '永康區', '東區', '仁德區', '北區', '南區', '中西區',
  '安平區', '安南區', '新市區', '善化區', '歸仁區', '安定區',
  '關廟區', '新營區', '佳里區', '麻豆區',
];

const TIME_SLOT_LABELS = {
  morning: '早場',
  afternoon: '午場',
  evening: '晚場',
};

const LEVEL_TAG_LABELS = {
  新手: '新手 (1–3級)',
  初階: '初階 (4–5級)',
  初中階: '初中階／中下 (6–7級)',
  中階: '中階 (8–9級)',
  中進階: '中進階／中上 (10–12級)',
  高階: '高階 (13–18級)',
};

const LEGACY_TAG_MAP = {
  歡樂新手: '新手',
  初級: '初階',
  初上: '初階',
  中下: '初中階',
  中級: '中階',
  中上以上: '中進階',
};

const BADMINTON_LEVEL_GUIDE = [
  {
    grades: '1–3 級',
    stage: '新手階',
    alias: '歡樂 / 新手・球齡約 1 年內',
    desc: '認識規則與雙打禮儀、發球穩定，定點高遠球可以來回。',
  },
  {
    grades: '4–5 級',
    stage: '初階',
    alias: '零打初階 / 初上・球齡 1–3 年',
    desc: '握拍正確、高遠球能打到中後場、會基本平推球與簡單腳步。',
  },
  {
    grades: '6–7 級',
    stage: '初中階',
    alias: '零打中下・球齡 3–5 年（臨打最大宗）',
    desc: '懂基本雙打輪轉、開始會殺球與切球，能穩定多拍對拉並具基本防守。',
  },
  {
    grades: '8–9 級',
    stage: '中階',
    alias: '零打中階・球齡 5–10 年',
    desc: '有基本戰略與打點、輪轉熟練，切殺長吊皆有七成以上穩定度與發力強度。',
  },
  {
    grades: '10–12 級',
    stage: '中進階',
    alias: '零打中上・球齡 10 年以上',
    desc: '輪轉活用、反拍能處理多數球路，高速走位並常有一擊得分能力。',
  },
  {
    grades: '13–15 級',
    stage: '高階',
    alias: '校隊前段 / 體保 / 社會甲組',
    desc: '各球路全面熟練、防守幾乎無死角、具高強度比賽經驗。',
  },
  {
    grades: '16–18 級',
    stage: '職業級',
    alias: '甲組菁英 / 國家代表隊',
    desc: '職業選手與國手水準（臨打寫到 17–18 級通常代表不設上限）。',
  },
];

const appState = {
  view: 'browse', // 'browse' | 'mine'
  dataset: null,
  sessions: [],
  filters: {
    datePreset: 'all', // 'all' | 'today' | 'tomorrow' | 'weekend' | 'custom'
    customDate: '',
    keyword: '',
    districts: [],
    timeSlots: [],
    levels: [],
    maxFee: '',
    hideFull: true,
  },
  favorites: loadFavorites(),
  registered: loadRegistered(),
  hiddenAuthors: loadHiddenAuthors(),
  hasSavedDefault: Boolean(loadDefaultFilters()),
};

const els = {
  syncMeta: document.getElementById('syncMeta'),
  openLevelGuideBtn: document.getElementById('openLevelGuideBtn'),
  refreshBtn: document.getElementById('refreshBtn'),
  viewTabs: document.querySelectorAll('.view-tab'),
  browseCountChip: document.getElementById('browseCountChip'),
  mineCountChip: document.getElementById('mineCountChip'),
  stickyFilters: document.getElementById('stickyFilters'),
  datePills: document.querySelectorAll('[data-date-preset]'),
  customDateRow: document.getElementById('customDateRow'),
  customDateInput: document.getElementById('customDateInput'),
  keywordInput: document.getElementById('keywordInput'),
  openFilterDrawerBtn: document.getElementById('openFilterDrawerBtn'),
  activeFilterBadge: document.getElementById('activeFilterBadge'),
  hideFullToggle: document.getElementById('hideFullToggle'),
  applyDefaultBtn: document.getElementById('applyDefaultBtn'),
  saveDefaultBtn: document.getElementById('saveDefaultBtn'),
  activeChipsBar: document.getElementById('activeChipsBar'),
  sampleBanner: document.getElementById('sampleBanner'),
  browseView: document.getElementById('browseView'),
  mineView: document.getElementById('mineView'),

  // Filter Drawer
  filterBackdrop: document.getElementById('filterBackdrop'),
  filterDrawer: document.getElementById('filterDrawer'),
  closeFilterDrawerBtn: document.getElementById('closeFilterDrawerBtn'),
  openLevelGuideFromFilterBtn: document.getElementById('openLevelGuideFromFilterBtn'),
  districtChips: document.getElementById('districtChips'),
  clearDistrictsBtn: document.getElementById('clearDistrictsBtn'),
  timeSlotChips: document.getElementById('timeSlotChips'),
  levelChips: document.getElementById('levelChips'),
  maxFeeChips: document.getElementById('maxFeeChips'),
  resetAllFiltersBtn: document.getElementById('resetAllFiltersBtn'),
  applyFiltersCloseBtn: document.getElementById('applyFiltersCloseBtn'),

  // Detail Drawer
  detailBackdrop: document.getElementById('detailBackdrop'),
  detailDrawer: document.getElementById('detailDrawer'),
  closeDetailDrawerBtn: document.getElementById('closeDetailDrawerBtn'),
  detailBody: document.getElementById('detailBody'),

  // Level Guide Drawer
  levelGuideBackdrop: document.getElementById('levelGuideBackdrop'),
  levelGuideDrawer: document.getElementById('levelGuideDrawer'),
  closeLevelGuideBtn: document.getElementById('closeLevelGuideBtn'),
  levelGuideBody: document.getElementById('levelGuideBody'),

  toast: document.getElementById('toast'),
};

let toastTimer = null;
function showToast(msg) {
  els.toast.textContent = msg;
  els.toast.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.add('hidden'), 2400);
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getTaiwanTodayIso() {
  const tw = new Date(Date.now() + 8 * 60 * 60 * 1000);
  const pad = (n) => String(n).padStart(2, '0');
  return `${tw.getUTCFullYear()}-${pad(tw.getUTCMonth() + 1)}-${pad(tw.getUTCDate())}`;
}

function addDaysIso(isoDate, delta) {
  const [y, m, d] = isoDate.split('-').map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d + delta));
  const pad = (n) => String(n).padStart(2, '0');
  return `${utc.getUTCFullYear()}-${pad(utc.getUTCMonth() + 1)}-${pad(utc.getUTCDate())}`;
}

function getUpcomingWeekendIsos(todayIso) {
  const [y, m, d] = todayIso.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 Sun .. 6 Sat
  const satOffset = dow === 0 ? -1 : 6 - dow;
  const sat = addDaysIso(todayIso, satOffset);
  const sun = addDaysIso(sat, 1);
  return new Set([sat, sun]);
}

function formatRelativeTime(isoStr) {
  if (!isoStr) return '尚未同步';
  const diffMin = Math.floor((Date.now() - Date.parse(isoStr)) / 60000);
  if (Number.isNaN(diffMin)) return isoStr;
  if (diffMin < 1) return '剛剛更新';
  if (diffMin < 60) return `${diffMin} 分鐘前更新`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr} 小時前更新`;
  const dt = new Date(isoStr);
  return `更新於 ${dt.toLocaleString('zh-TW', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}`;
}

function applySavedDefaultFilters(silent = false) {
  const saved = loadDefaultFilters();
  if (!saved) return false;
  appState.filters.districts = Array.isArray(saved.districts) ? [...saved.districts] : [];
  appState.filters.timeSlots = Array.isArray(saved.timeSlots) ? [...saved.timeSlots] : [];
  appState.filters.levels = Array.isArray(saved.levels) ? [...saved.levels] : [];
  appState.filters.maxFee = saved.maxFee ?? '';
  appState.filters.hideFull = saved.hideFull !== false;
  els.hideFullToggle.checked = appState.filters.hideFull;
  if (!silent) showToast('已套用你的預設篩選條件');
  return true;
}

function getFilteredSessions() {
  const f = appState.filters;
  const todayIso = getTaiwanTodayIso();
  const tomorrowIso = addDaysIso(todayIso, 1);
  const weekendSet = getUpcomingWeekendIsos(todayIso);
  const kw = f.keyword.trim().toLowerCase();

  return appState.sessions.filter((s) => {
    // 隱藏過期場次（早於今天），除非使用者自選特定過去日期
    if (s.date && s.date < todayIso && f.datePreset !== 'custom') {
      return false;
    }

    if (s.authorName && appState.hiddenAuthors.has(s.authorName)) {
      return false;
    }

    if (f.hideFull && s.isFull) return false;

    if (f.datePreset === 'today' && s.date !== todayIso) return false;
    if (f.datePreset === 'tomorrow' && s.date !== tomorrowIso) return false;
    if (f.datePreset === 'weekend' && (!s.date || !weekendSet.has(s.date))) return false;
    if (f.datePreset === 'custom' && f.customDate && s.date !== f.customDate) return false;

    if (f.districts.length > 0 && !f.districts.includes(s.district)) return false;
    if (f.timeSlots.length > 0 && !f.timeSlots.includes(s.timeSlot)) return false;

    if (f.levels.length > 0) {
      const normalizedTags = (s.levelTags || []).map((t) => LEGACY_TAG_MAP[t] || t);
      if (!normalizedTags.some((t) => f.levels.includes(t))) return false;
    }

    if (f.maxFee !== '' && f.maxFee !== null) {
      const cap = Number(f.maxFee);
      const compareFee = s.feeMin ?? s.feeMax;
      if (compareFee === null || compareFee > cap) return false;
    }

    if (kw) {
      const haystack = [
        s.venueName,
        s.district,
        s.authorName,
        s.shuttleBrand,
        s.levelText,
        s.rawText,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(kw)) return false;
    }

    return true;
  });
}

function renderDistrictChips() {
  const counts = new Map();
  const todayIso = getTaiwanTodayIso();
  for (const s of appState.sessions) {
    if (s.date && s.date < todayIso) continue;
    if (!s.district) continue;
    counts.set(s.district, (counts.get(s.district) || 0) + 1);
  }

  const allDistricts = Array.from(new Set([...TAINAN_DISTRICT_ORDER, ...counts.keys()]));
  // 有場次的行政區優先排前面
  allDistricts.sort((a, b) => {
    const ca = counts.get(a) || 0;
    const cb = counts.get(b) || 0;
    if (ca > 0 && cb === 0) return -1;
    if (cb > 0 && ca === 0) return 1;
    return TAINAN_DISTRICT_ORDER.indexOf(a) - TAINAN_DISTRICT_ORDER.indexOf(b);
  });

  els.districtChips.innerHTML = allDistricts
    .map((dist) => {
      const active = appState.filters.districts.includes(dist);
      const count = counts.get(dist) || 0;
      const countText = count > 0 ? ` (${count})` : '';
      return `<button type="button" class="select-chip${active ? ' active' : ''}" data-district="${escapeHtml(dist)}">${escapeHtml(dist)}${countText}</button>`;
    })
    .join('');
}

function syncDrawerSelections() {
  renderDistrictChips();

  els.timeSlotChips.querySelectorAll('[data-timeslot]').forEach((btn) => {
    btn.classList.toggle('active', appState.filters.timeSlots.includes(btn.dataset.timeslot));
  });

  els.levelChips.querySelectorAll('[data-level]').forEach((btn) => {
    btn.classList.toggle('active', appState.filters.levels.includes(btn.dataset.level));
  });

  els.maxFeeChips.querySelectorAll('[data-maxfee]').forEach((btn) => {
    btn.classList.toggle('active', String(appState.filters.maxFee) === btn.dataset.maxfee);
  });
}

function renderActiveFilterSummary() {
  const f = appState.filters;
  const chips = [];

  f.districts.forEach((d) => chips.push({ type: 'district', value: d, label: d }));
  f.timeSlots.forEach((t) => chips.push({ type: 'timeSlot', value: t, label: TIME_SLOT_LABELS[t] || t }));
  f.levels.forEach((l) => chips.push({ type: 'level', value: l, label: LEVEL_TAG_LABELS[l] || l }));
  if (f.maxFee !== '') chips.push({ type: 'maxFee', value: f.maxFee, label: `$${f.maxFee}以下` });

  const count = chips.length;
  els.activeFilterBadge.textContent = String(count);
  els.activeFilterBadge.classList.toggle('hidden', count === 0);
  els.openFilterDrawerBtn.classList.toggle('has-active', count > 0);
  els.applyDefaultBtn.classList.toggle('hidden', !appState.hasSavedDefault);

  if (count === 0) {
    els.activeChipsBar.classList.add('hidden');
    els.activeChipsBar.innerHTML = '';
    return;
  }

  els.activeChipsBar.classList.remove('hidden');
  els.activeChipsBar.innerHTML = chips
    .map(
      (c) => `
      <span class="active-chip">
        ${escapeHtml(c.label)}
        <button type="button" data-remove-type="${c.type}" data-remove-val="${escapeHtml(c.value)}" aria-label="移除 ${escapeHtml(c.label)}">✕</button>
      </span>`,
    )
    .join('');
}

function formatOriginalLevel(levelText) {
  const trimmed = String(levelText || '').trim();
  if (!trimmed) return '';
  return trimmed.length > 26 ? `${trimmed.slice(0, 25)}…` : trimmed;
}

function renderSessionCardHtml(s) {
  const isFav = appState.favorites.has(s.sessionId);
  const isReg = appState.registered.has(s.sessionId);
  const timeText = s.startTime
    ? `${s.startTime}${s.endTime ? `–${s.endTime}` : ''}`
    : (TIME_SLOT_LABELS[s.timeSlot] || '時間見原文');

  const statusBadge = isReg
    ? '<span class="status-badge registered">✓ 已報名</span>'
    : s.isFull
      ? '<span class="status-badge full">已額滿</span>'
      : s.spotsLeft !== null
        ? `<span class="status-badge open">缺 ${s.spotsLeft} 位</span>`
        : '<span class="status-badge unknown">洽原文</span>';

  const hasLine = Boolean(s.contact?.lineUrl || s.contact?.lineId);
  const mapsUrl = buildGoogleMapsUrl(s);

  const metaPills = [];
  if (s.feeText) metaPills.push(`<span class="meta-pill fee">${escapeHtml(s.feeText)}</span>`);

  // 程度優先原汁原味保留貼文原本寫法
  const origLevel = formatOriginalLevel(s.levelText);
  if (origLevel) {
    metaPills.push(`<span class="meta-pill level-orig">${escapeHtml(origLevel)}</span>`);
  } else if (s.levelTags?.length) {
    metaPills.push(`<span class="meta-pill level-orig">${escapeHtml(s.levelTags.join('～'))}</span>`);
  }

  // 若有台灣羽球推廣協會 1-18 級參考區間，顯示可點擊對照的徽章
  if (Array.isArray(s.levelGradeRange) && s.levelGradeRange.length === 2) {
    const [g1, g2] = s.levelGradeRange;
    const rangeLabel = g1 === g2 ? `${g1}級` : `${g1}–${g2}級`;
    const alreadyMentionsGrade = /級|lv/i.test(origLevel);
    const pillLabel = alreadyMentionsGrade ? '📊 1–18級表' : `參考 ${rangeLabel}`;
    metaPills.push(
      `<button type="button" class="meta-pill grade-ref" data-open-level-guide="1" title="查看台灣羽球推廣協會 1–18 級分級表">${escapeHtml(pillLabel)}</button>`,
    );
  }

  if (s.shuttleBrand) metaPills.push(`<span class="meta-pill">🏸 ${escapeHtml(s.shuttleBrand)}</span>`);

  const lineBtnHtml = hasLine
    ? `<button type="button" class="action-btn line" data-line-id="${escapeHtml(s.contact.lineId || '')}" data-line-url="${escapeHtml(s.contact.lineUrl || '')}">LINE</button>`
    : '';

  return `
    <article class="game-card${s.isFull ? ' is-full' : ''}${isReg ? ' is-registered' : ''}" data-session-id="${escapeHtml(s.sessionId)}">
      <div class="card-top">
        <div class="time-block">
          <span class="time-text">${escapeHtml(timeText)}</span>
          ${statusBadge}
        </div>
        <div class="card-bookmark-btns">
          <button type="button" class="mini-icon-btn${isFav ? ' fav-active' : ''}" data-toggle-fav="${escapeHtml(s.sessionId)}" aria-label="收藏場次" title="收藏">
            ${isFav ? '★' : '☆'}
          </button>
          <button type="button" class="mini-icon-btn${isReg ? ' reg-active' : ''}" data-toggle-reg="${escapeHtml(s.sessionId)}" aria-label="標記已報名" title="標記已報名">
            ${isReg ? '✓ 已報' : '+ 報名'}
          </button>
        </div>
      </div>

      <div class="venue-row">
        ${s.district ? `<span class="district-tag">${escapeHtml(s.district)}</span>` : ''}
        <span class="venue-name">${escapeHtml(s.venueName || '場館見原文')}</span>
        ${s.courtInfo ? `<span class="court-sub">${escapeHtml(s.courtInfo)}</span>` : ''}
      </div>

      ${metaPills.length ? `<div class="meta-row">${metaPills.join('')}</div>` : ''}

      <div class="card-actions${hasLine ? '' : ' no-line'}">
        <a class="action-btn fb" href="${escapeHtml(s.postUrl || 'https://www.facebook.com/')}" target="_blank" rel="noopener">FB 報名</a>
        ${lineBtnHtml}
        <a class="action-btn" href="${escapeHtml(mapsUrl)}" target="_blank" rel="noopener">地圖</a>
        <button type="button" class="action-btn" data-open-detail="${escapeHtml(s.sessionId)}">全文</button>
      </div>
    </article>
  `;
}

function renderBrowseView() {
  const filtered = getFilteredSessions();
  els.browseCountChip.textContent = String(filtered.length);
  els.applyFiltersCloseBtn.textContent = `查看符合場次（${filtered.length}）`;
  renderActiveFilterSummary();

  if (filtered.length === 0) {
    els.browseView.innerHTML = `
      <div class="empty-box">
        <h3>目前沒有符合條件的臨打場次</h3>
        <p>可以放寬行政區、程度或費用篩選，或取消勾選「隱藏已額滿」看看。</p>
        <button type="button" class="btn-outline" id="emptyResetBtn">清除所有篩選</button>
      </div>
    `;
    const btn = document.getElementById('emptyResetBtn');
    if (btn) btn.addEventListener('click', resetAllFilters);
    return;
  }

  // 依日期分組
  const groups = new Map();
  for (const s of filtered) {
    const key = s.date || 'tbd';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(s);
  }

  const todayIso = getTaiwanTodayIso();
  const tomorrowIso = addDaysIso(todayIso, 1);

  const html = Array.from(groups.entries())
    .map(([dateKey, items]) => {
      let heading = '日期待確認（請展開原文確認）';
      let relTag = '';
      if (dateKey !== 'tbd') {
        const [, mm, dd] = dateKey.split('-');
        const dow = items[0].dayOfWeek ? `（週${items[0].dayOfWeek}）` : '';
        heading = `${Number(mm)}/${Number(dd)}${dow}`;
        if (dateKey === todayIso) relTag = '<span class="date-relative-tag">今天</span>';
        else if (dateKey === tomorrowIso) relTag = '<span class="date-relative-tag tomorrow">明天</span>';
      }

      return `
        <section class="date-group">
          <div class="date-group-header">
            <h2 class="date-group-title">${escapeHtml(heading)} ${relTag}</h2>
            <span class="date-group-count">${items.length} 場</span>
          </div>
          <div class="cards-stack">
            ${items.map(renderSessionCardHtml).join('')}
          </div>
        </section>
      `;
    })
    .join('');

  els.browseView.innerHTML = html;
}

function renderMineView() {
  const byId = new Map(appState.sessions.map((s) => [s.sessionId, s]));
  const regSessions = Array.from(appState.registered).map((id) => byId.get(id)).filter(Boolean);
  const favSessions = Array.from(appState.favorites)
    .filter((id) => !appState.registered.has(id))
    .map((id) => byId.get(id))
    .filter(Boolean);

  const totalMine = regSessions.length + favSessions.length;
  els.mineCountChip.textContent = String(totalMine);

  let html = '';

  html += `<div class="mine-section">
    <h2 class="mine-heading">✓ 已報名場次（${regSessions.length}）</h2>
    ${
      regSessions.length > 0
        ? `<div class="cards-stack">${regSessions.map((s) => {
            const calUrl = buildGoogleCalendarUrl(s);
            return `${renderSessionCardHtml(s).replace(
              '</article>',
              `<div style="margin-top:8px;"><a class="action-btn" style="width:100%;" href="${escapeHtml(calUrl)}" target="_blank" rel="noopener">📅 加入 Google 日曆提醒</a></div></article>`,
            )}`;
          }).join('')}</div>`
        : '<div class="empty-box"><p>尚未標記已報名場次。點場次卡片右上角的「+ 報名」就能加入行事清單。</p></div>'
    }
  </div>`;

  html += `<div class="mine-section">
    <h2 class="mine-heading">★ 收藏觀望中（${favSessions.length}）</h2>
    ${
      favSessions.length > 0
        ? `<div class="cards-stack">${favSessions.map(renderSessionCardHtml).join('')}</div>`
        : '<div class="empty-box"><p>點卡片上的「☆」就能先把有興趣的場次存起來慢慢挑。</p></div>'
    }
  </div>`;

  if (appState.hiddenAuthors.size > 0) {
    html += `
      <div class="hidden-manage">
        <strong>已隱藏的球團／發文者（點一下恢復顯示）</strong>
        <div class="hidden-author-list">
          ${Array.from(appState.hiddenAuthors)
            .map((a) => `<button type="button" class="restore-chip" data-restore-author="${escapeHtml(a)}">${escapeHtml(a)} ✕</button>`)
            .join('')}
        </div>
      </div>
    `;
  }

  els.mineView.innerHTML = html;
}

function renderAll() {
  renderBrowseView();
  renderMineView();
  els.stickyFilters.classList.toggle('hidden', appState.view !== 'browse');
  els.browseView.classList.toggle('hidden', appState.view !== 'browse');
  els.mineView.classList.toggle('hidden', appState.view !== 'mine');
}

function openFilterDrawer() {
  syncDrawerSelections();
  els.filterBackdrop.classList.remove('hidden');
  els.filterDrawer.classList.remove('hidden');
  document.body.style.overflow = 'hidden';
}

function closeFilterDrawer() {
  els.filterBackdrop.classList.add('hidden');
  els.filterDrawer.classList.add('hidden');
  document.body.style.overflow = '';
}

function openDetailDrawer(sessionId) {
  const s = appState.sessions.find((item) => item.sessionId === sessionId);
  if (!s) return;

  const calUrl = buildGoogleCalendarUrl(s);
  const mapsUrl = buildGoogleMapsUrl(s);
  const dateDisplay = s.date ? `${s.date}（週${s.dayOfWeek || ''}）` : '未辨識日期';
  const timeDisplay = s.startTime ? `${s.startTime}${s.endTime ? `–${s.endTime}` : ''}` : '見原文';
  const postedDisplay = s.postedAt
    ? new Date(s.postedAt).toLocaleString('zh-TW', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
    : '未知';

  els.detailBody.innerHTML = `
    <div class="detail-meta-grid">
      <div class="detail-meta-item">
        <span>日期與時間</span>
        <strong>${escapeHtml(dateDisplay)} ${escapeHtml(timeDisplay)}</strong>
      </div>
      <div class="detail-meta-item">
        <span>地點球館</span>
        <strong>${escapeHtml(s.district || '')} ${escapeHtml(s.venueName || '見原文')}</strong>
      </div>
      <div class="detail-meta-item">
        <span>費用與用球</span>
        <strong>${escapeHtml(s.feeText || '見原文')}${s.shuttleBrand ? ` / ${escapeHtml(s.shuttleBrand)}` : ''}</strong>
      </div>
      <div class="detail-meta-item">
        <span>程度與報名</span>
        <strong>${escapeHtml(s.levelText || '見原文')}</strong>
      </div>
    </div>

    <div class="raw-post-box">${escapeHtml(s.rawText)}</div>

    <div class="detail-actions-stack">
      <a class="action-btn fb" href="${escapeHtml(s.postUrl || 'https://www.facebook.com/')}" target="_blank" rel="noopener">前往 Facebook 原文報名</a>
      <div class="detail-actions-row">
        <a class="action-btn" href="${escapeHtml(calUrl)}" target="_blank" rel="noopener">📅 加入 Google 日曆</a>
        <a class="action-btn" href="${escapeHtml(mapsUrl)}" target="_blank" rel="noopener">📍 開啟 Google 地圖</a>
      </div>
      ${
        s.contact?.lineId || s.contact?.lineUrl
          ? `<button type="button" class="action-btn line" data-line-id="${escapeHtml(s.contact.lineId || '')}" data-line-url="${escapeHtml(s.contact.lineUrl || '')}">
              LINE 聯絡${s.contact.lineId ? `（${escapeHtml(s.contact.lineId)}）` : ''}
            </button>`
          : ''
      }
      <button type="button" class="btn-outline" data-hide-author="${escapeHtml(s.authorName || '')}">隱藏此團主（${escapeHtml(s.authorName || '未知')}）</button>
    </div>

    <p class="detail-subtle-note">
      發文者：${escapeHtml(s.authorName)} ・ 發文時間：${escapeHtml(postedDisplay)} ・ 解析方式：${s.parseSource === 'gemini' ? 'Gemini AI' : '內建規則引擎'}
    </p>
  `;

  els.detailBackdrop.classList.remove('hidden');
  els.detailDrawer.classList.remove('hidden');
  document.body.style.overflow = 'hidden';
}

function closeDetailDrawer() {
  els.detailBackdrop.classList.add('hidden');
  els.detailDrawer.classList.add('hidden');
  document.body.style.overflow = '';
}

function openLevelGuideDrawer() {
  els.levelGuideBody.innerHTML = `
    <p class="level-guide-intro">
      參考<strong>台灣羽球推廣協會 1–18 級（7 階段）分級制度</strong>整理。本工具卡片會優先保留原貼文寫法，方便對照各球團標準。
    </p>
    <div class="level-guide-list">
      ${BADMINTON_LEVEL_GUIDE.map(
        (row) => `
        <div class="level-guide-row">
          <div class="level-guide-top">
            <span class="level-guide-badge">${escapeHtml(row.grades)}｜${escapeHtml(row.stage)}</span>
            <span class="level-guide-alias">${escapeHtml(row.alias)}</span>
          </div>
          <p class="level-guide-desc">${escapeHtml(row.desc)}</p>
        </div>`,
      ).join('')}
    </div>
    <div class="level-guide-tip">
      💡 <strong>報隊小技巧</strong>：各球團對文字描述（如「中下」「中階」）標準略有浮動，建議寧低勿高，也可直接告知團主球齡與會的球路讓主揪幫忙判斷。
    </div>
  `;
  els.levelGuideBackdrop.classList.remove('hidden');
  els.levelGuideDrawer.classList.remove('hidden');
  document.body.style.overflow = 'hidden';
}

function closeLevelGuideDrawer() {
  els.levelGuideBackdrop.classList.add('hidden');
  els.levelGuideDrawer.classList.add('hidden');
  document.body.style.overflow = '';
}

function resetAllFilters() {
  appState.filters = {
    datePreset: 'all',
    customDate: '',
    keyword: '',
    districts: [],
    timeSlots: [],
    levels: [],
    maxFee: '',
    hideFull: true,
  };
  els.keywordInput.value = '';
  els.hideFullToggle.checked = true;
  els.customDateRow.classList.add('hidden');
  els.datePills.forEach((b) => b.classList.toggle('active', b.dataset.datePreset === 'all'));
  syncDrawerSelections();
  renderAll();
  showToast('已重設全部篩選條件');
}

async function fetchDataset(bustCache = false) {
  els.refreshBtn.classList.add('spinning');
  try {
    const url = bustCache ? `data/games.json?t=${Date.now()}` : 'data/games.json';
    const res = await fetch(url, { cache: bustCache ? 'no-store' : 'default' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    appState.dataset = data;
    appState.sessions = Array.isArray(data.sessions) ? data.sessions : [];

    els.syncMeta.textContent = `${formatRelativeTime(data.updatedAt)} ・ 共 ${appState.sessions.length} 場`;
    const isSample = (data.sources || []).some((s) => s.groupId === 'sample-tainan-badminton');
    els.sampleBanner.classList.toggle('hidden', !isSample);

    renderAll();
    if (bustCache) showToast('已重新載入最新場次');
  } catch (err) {
    els.syncMeta.textContent = '載入失敗，請檢查網路或重新整理';
    els.browseView.innerHTML = `<div class="empty-box"><h3>無法載入臨打資料</h3><p>${escapeHtml(err.message)}</p></div>`;
  } finally {
    els.refreshBtn.classList.remove('spinning');
  }
}

async function handleCardInteractions(e) {
  const levelGuideBtn = e.target.closest('[data-open-level-guide]');
  if (levelGuideBtn) {
    openLevelGuideDrawer();
    return;
  }

  const favBtn = e.target.closest('[data-toggle-fav]');
  if (favBtn) {
    const id = favBtn.dataset.toggleFav;
    if (appState.favorites.has(id)) {
      appState.favorites.delete(id);
      showToast('已取消收藏');
    } else {
      appState.favorites.add(id);
      showToast('已加入收藏');
    }
    saveFavorites(appState.favorites);
    renderAll();
    return;
  }

  const regBtn = e.target.closest('[data-toggle-reg]');
  if (regBtn) {
    const id = regBtn.dataset.toggleReg;
    if (appState.registered.has(id)) {
      appState.registered.delete(id);
      showToast('已取消報名標記');
    } else {
      appState.registered.add(id);
      showToast('已標記報名！可至「我的清單」加到 Google 日曆');
    }
    saveRegistered(appState.registered);
    renderAll();
    return;
  }

  const detailBtn = e.target.closest('[data-open-detail]');
  if (detailBtn) {
    openDetailDrawer(detailBtn.dataset.openDetail);
    return;
  }

  const lineBtn = e.target.closest('[data-line-id], [data-line-url]');
  if (lineBtn) {
    const lineId = lineBtn.dataset.lineId;
    const lineUrl = lineBtn.dataset.lineUrl;
    if (lineId) {
      await copyToClipboard(lineId).catch(() => {});
      showToast(`已複製 LINE ID：${lineId}`);
    }
    if (lineUrl) {
      window.open(lineUrl, '_blank', 'noopener');
    }
    return;
  }

  const hideAuthorBtn = e.target.closest('[data-hide-author]');
  if (hideAuthorBtn) {
    const author = hideAuthorBtn.dataset.hideAuthor;
    if (author) {
      appState.hiddenAuthors.add(author);
      saveHiddenAuthors(appState.hiddenAuthors);
      closeDetailDrawer();
      renderAll();
      showToast(`已隱藏「${author}」，可在我的清單恢復`);
    }
    return;
  }

  const restoreBtn = e.target.closest('[data-restore-author]');
  if (restoreBtn) {
    const author = restoreBtn.dataset.restoreAuthor;
    appState.hiddenAuthors.delete(author);
    saveHiddenAuthors(appState.hiddenAuthors);
    renderAll();
    showToast(`已恢復顯示「${author}」`);
  }
}

// 綁定事件
els.refreshBtn.addEventListener('click', () => fetchDataset(true));

els.viewTabs.forEach((tab) => {
  tab.addEventListener('click', () => {
    appState.view = tab.dataset.view;
    els.viewTabs.forEach((b) => {
      const active = b.dataset.view === appState.view;
      b.classList.toggle('active', active);
      b.setAttribute('aria-selected', String(active));
    });
    renderAll();
  });
});

els.datePills.forEach((btn) => {
  btn.addEventListener('click', () => {
    const preset = btn.dataset.datePreset;
    appState.filters.datePreset = preset;
    els.datePills.forEach((b) => b.classList.toggle('active', b.dataset.datePreset === preset));
    els.customDateRow.classList.toggle('hidden', preset !== 'custom');
    if (preset === 'custom' && !els.customDateInput.value) {
      els.customDateInput.value = getTaiwanTodayIso();
      appState.filters.customDate = els.customDateInput.value;
    }
    renderBrowseView();
  });
});

els.customDateInput.addEventListener('change', (e) => {
  appState.filters.customDate = e.target.value;
  renderBrowseView();
});

els.keywordInput.addEventListener('input', (e) => {
  appState.filters.keyword = e.target.value;
  renderBrowseView();
});

els.hideFullToggle.addEventListener('change', (e) => {
  appState.filters.hideFull = e.target.checked;
  renderBrowseView();
});

els.saveDefaultBtn.addEventListener('click', () => {
  saveDefaultFilters(appState.filters);
  appState.hasSavedDefault = true;
  renderActiveFilterSummary();
  showToast('已記住目前條件，下次開啟自動套用');
});

els.applyDefaultBtn.addEventListener('click', () => {
  applySavedDefaultFilters(false);
  renderBrowseView();
});

els.activeChipsBar.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-remove-type]');
  if (!btn) return;
  const { removeType, removeVal } = btn.dataset;
  if (removeType === 'district') {
    appState.filters.districts = appState.filters.districts.filter((v) => v !== removeVal);
  } else if (removeType === 'timeSlot') {
    appState.filters.timeSlots = appState.filters.timeSlots.filter((v) => v !== removeVal);
  } else if (removeType === 'level') {
    appState.filters.levels = appState.filters.levels.filter((v) => v !== removeVal);
  } else if (removeType === 'maxFee') {
    appState.filters.maxFee = '';
  }
  renderBrowseView();
});

// 抽屜事件
els.openFilterDrawerBtn.addEventListener('click', openFilterDrawer);
els.closeFilterDrawerBtn.addEventListener('click', closeFilterDrawer);
els.filterBackdrop.addEventListener('click', closeFilterDrawer);
els.applyFiltersCloseBtn.addEventListener('click', closeFilterDrawer);
els.resetAllFiltersBtn.addEventListener('click', resetAllFilters);

els.clearDistrictsBtn.addEventListener('click', () => {
  appState.filters.districts = [];
  syncDrawerSelections();
  renderBrowseView();
});

els.districtChips.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-district]');
  if (!btn) return;
  const val = btn.dataset.district;
  const idx = appState.filters.districts.indexOf(val);
  if (idx >= 0) appState.filters.districts.splice(idx, 1);
  else appState.filters.districts.push(val);
  btn.classList.toggle('active');
  renderBrowseView();
});

els.timeSlotChips.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-timeslot]');
  if (!btn) return;
  const val = btn.dataset.timeslot;
  const idx = appState.filters.timeSlots.indexOf(val);
  if (idx >= 0) appState.filters.timeSlots.splice(idx, 1);
  else appState.filters.timeSlots.push(val);
  btn.classList.toggle('active');
  renderBrowseView();
});

els.levelChips.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-level]');
  if (!btn) return;
  const val = btn.dataset.level;
  const idx = appState.filters.levels.indexOf(val);
  if (idx >= 0) appState.filters.levels.splice(idx, 1);
  else appState.filters.levels.push(val);
  btn.classList.toggle('active');
  renderBrowseView();
});

els.maxFeeChips.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-maxfee]');
  if (!btn) return;
  appState.filters.maxFee = btn.dataset.maxfee;
  els.maxFeeChips.querySelectorAll('[data-maxfee]').forEach((b) =>
    b.classList.toggle('active', b === btn),
  );
  renderBrowseView();
});

els.closeDetailDrawerBtn.addEventListener('click', closeDetailDrawer);
els.detailBackdrop.addEventListener('click', closeDetailDrawer);

els.openLevelGuideBtn.addEventListener('click', openLevelGuideDrawer);
els.openLevelGuideFromFilterBtn.addEventListener('click', () => {
  closeFilterDrawer();
  openLevelGuideDrawer();
});
els.closeLevelGuideBtn.addEventListener('click', closeLevelGuideDrawer);
els.levelGuideBackdrop.addEventListener('click', closeLevelGuideDrawer);

els.browseView.addEventListener('click', handleCardInteractions);
els.mineView.addEventListener('click', handleCardInteractions);
els.detailBody.addEventListener('click', handleCardInteractions);

// 註冊 PWA Service Worker
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

// 初始化：自動載入使用者預設篩選條件並抓取場次
applySavedDefaultFilters(true);
fetchDataset(false);
