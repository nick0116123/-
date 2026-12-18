/**
 * 手機本機 localStorage 狀態管理
 * 儲存：預設篩選條件、收藏場次、已報名場次、已隱藏團主。
 */

const KEYS = {
  DEFAULT_FILTERS: 'tnb_default_filters_v1',
  FAVORITES: 'tnb_favorites_v1',
  REGISTERED: 'tnb_registered_v1',
  HIDDEN_AUTHORS: 'tnb_hidden_authors_v1',
};

function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // 隱私瀏覽模式或空間滿時靜默降級
  }
}

export function loadDefaultFilters() {
  return readJson(KEYS.DEFAULT_FILTERS, null);
}

export function saveDefaultFilters(filters) {
  writeJson(KEYS.DEFAULT_FILTERS, {
    districts: filters.districts || [],
    timeSlots: filters.timeSlots || [],
    levels: filters.levels || [],
    maxFee: filters.maxFee ?? '',
    hideFull: Boolean(filters.hideFull),
  });
}

export function loadFavorites() {
  return new Set(readJson(KEYS.FAVORITES, []));
}

export function saveFavorites(set) {
  writeJson(KEYS.FAVORITES, Array.from(set));
}

export function loadRegistered() {
  return new Set(readJson(KEYS.REGISTERED, []));
}

export function saveRegistered(set) {
  writeJson(KEYS.REGISTERED, Array.from(set));
}

export function loadHiddenAuthors() {
  return new Set(readJson(KEYS.HIDDEN_AUTHORS, []));
}

export function saveHiddenAuthors(set) {
  writeJson(KEYS.HIDDEN_AUTHORS, Array.from(set));
}
