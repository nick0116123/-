/**
 * Facebook 社團頁面 DOM 擷取腳本（Content Script）
 *
 * 設計重點：
 * 1. 僅在使用者於已登入之正常分頁手動點擊「開始抓取」後運作。
 * 2. 採用隨機延遲的擬人化捲動節奏，並自動點擊「查看更多 / See more」展開折疊長文。
 * 3. 優先使用語意屬性（role="article", dir="auto", href="/posts/"）降低 FB class 混淆變動影響。
 * 4. 支援隨時中斷，並排除留言區文字避免干擾主貼文解析。
 */

(() => {
  if (window.__TAINAN_BADMINTON_SCRAPER_LOADED__) return;
  window.__TAINAN_BADMINTON_SCRAPER_LOADED__ = true;

  let isRunning = false;
  let shouldStop = false;

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const randomBetween = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;

  function simpleHash(input) {
    const str = String(input || '');
    let hash = 0x811c9dc5;
    for (let i = 0; i < str.length; i += 1) {
      hash ^= str.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193);
    }
    return (hash >>> 0).toString(16).padStart(8, '0');
  }

  function formatTaiwanIso(date) {
    const tw = new Date(date.getTime() + 8 * 60 * 60 * 1000);
    const pad = (n) => String(n).padStart(2, '0');
    return `${tw.getUTCFullYear()}-${pad(tw.getUTCMonth() + 1)}-${pad(tw.getUTCDate())}T${pad(tw.getUTCHours())}:${pad(tw.getUTCMinutes())}:${pad(tw.getUTCSeconds())}+08:00`;
  }

  function getGroupMeta() {
    const url = window.location.href.split('?')[0];
    const match = url.match(/facebook\.com\/groups\/([^/]+)/i);
    const groupId = match ? match[1] : 'unknown-group';
    const h1 = document.querySelector('h1');
    const groupName = h1?.innerText?.trim() || document.title.replace(/\s*\|\s*Facebook.*$/i, '').trim() || 'FB 羽球社團';
    return { groupId, groupName, groupUrl: url };
  }

  function cleanFbUrl(href) {
    if (!href) return null;
    try {
      const u = new URL(href, window.location.origin);
      const multi = u.searchParams.get('multi_permalinks');
      if (multi) {
        return `${u.origin}${u.pathname}?multi_permalinks=${multi}`;
      }
      return `${u.origin}${u.pathname}`;
    } catch {
      return href;
    }
  }

  function parseRelativeTimestamp(label) {
    const now = new Date();
    if (!label) return formatTaiwanIso(now);
    const text = label.trim();

    // 剛剛 / 分鐘 / 小時 / 天
    const minMatch = text.match(/(\d+)\s*(?:分鐘|分|m\b|min)/i);
    if (minMatch) return formatTaiwanIso(new Date(now.getTime() - Number(minMatch[1]) * 60 * 1000));

    const hrMatch = text.match(/(\d+)\s*(?:小時|時|h\b|hr)/i);
    if (hrMatch) return formatTaiwanIso(new Date(now.getTime() - Number(hrMatch[1]) * 3600 * 1000));

    const dayMatch = text.match(/(\d+)\s*(?:天|日|d\b)/i);
    if (dayMatch) return formatTaiwanIso(new Date(now.getTime() - Number(dayMatch[1]) * 86400 * 1000));

    if (/昨天|yesterday/i.test(text)) {
      return formatTaiwanIso(new Date(now.getTime() - 86400 * 1000));
    }

    // 12月18日
    const mdMatch = text.match(/(\d{1,2})\s*月\s*(\d{1,2})\s*日/);
    if (mdMatch) {
      const year = now.getFullYear();
      const d = new Date(year, Number(mdMatch[1]) - 1, Number(mdMatch[2]), 12, 0, 0);
      return formatTaiwanIso(d);
    }

    return formatTaiwanIso(now);
  }

  /**
   * 取得頂層貼文節點（排除留言層級的巢狀 role="article"）。
   */
  function getTopLevelArticles() {
    const feed = document.querySelector('[role="feed"]') || document.body;
    const all = Array.from(feed.querySelectorAll('[role="article"]'));
    return all.filter((el) => {
      const parentArticle = el.parentElement?.closest('[role="article"]');
      return !parentArticle;
    });
  }

  /**
   * 嘗試展開貼文內的「查看更多 / See more」按鈕（僅限主文區，不點留言區）。
   */
  async function expandSeeMore(article) {
    const candidates = Array.from(article.querySelectorAll('div[role="button"], span[role="button"]'));
    let clicked = false;
    for (const btn of candidates) {
      if (btn.closest('[aria-label*="留言"], [aria-label*="Comment"]')) continue;
      const text = (btn.innerText || '').trim();
      if (/^(查看更多|顯示更多|See more)$/i.test(text)) {
        try {
          btn.click();
          clicked = true;
        } catch {
          // 忽略偶發不可點擊節點
        }
      }
    }
    if (clicked) {
      await sleep(220);
    }
  }

  /**
   * 從單一貼文節點擷取網址、作者、發文時間與完整主文。
   */
  function extractArticleData(article, groupMeta) {
    // 1. 貼文連結與時間文字
    const links = Array.from(article.querySelectorAll('a[href]'));
    let postUrl = null;
    let timeText = '';

    for (const a of links) {
      if (a.closest('[aria-label*="留言"], [aria-label*="Comment"]')) continue;
      const href = a.getAttribute('href') || '';
      if (/\/posts\/|\/permalink\/|multi_permalinks=|story_fbid=/i.test(href)) {
        postUrl = cleanFbUrl(href);
        const label = a.getAttribute('aria-label') || a.innerText || '';
        if (label && label.length < 40) timeText = label.trim();
        break;
      }
    }

    // 2. 作者名稱
    let authorName = '社團球友';
    const headerCandidates = article.querySelectorAll('h2 a, h3 a, h4 a, strong a, h2 span, h3 span');
    for (const node of headerCandidates) {
      const t = (node.innerText || '').trim();
      if (t && t.length >= 1 && t.length <= 40 && !/^(讚|留言|分享|查看更多|追蹤)$/.test(t)) {
        authorName = t;
        break;
      }
    }

    // 3. 主貼文內容（排除留言區與互動列）
    let rawText = '';
    const msgBox = article.querySelector('[data-ad-preview="message"], [data-ad-comet-preview="message"]');
    if (msgBox) {
      rawText = msgBox.innerText.trim();
    } else {
      const blocks = Array.from(article.querySelectorAll('div[dir="auto"]'))
        .filter((el) => {
          if (el.closest('[aria-label*="留言"], [aria-label*="Comment"]')) return false;
          if (el.closest('form')) return false;
          // 排除內層重複文字
          if (el.parentElement?.closest('div[dir="auto"]')) return false;
          return true;
        })
        .map((el) => el.innerText.trim())
        .filter((t) => t.length >= 6 && !/^(讚|留言|分享|全部留言|最相關)$/.test(t));

      rawText = blocks.join('\n').trim();
    }

    if (!rawText || rawText.length < 10) return null;

    // 清除尾端殘留「收合 / See less」
    rawText = rawText.replace(/\n?(查看更多|顯示較少|See more|See less)\s*$/i, '').trim();

    const postKey = postUrl || `${authorName}|${simpleHash(rawText.slice(0, 80))}`;
    return {
      postKey,
      postUrl: postUrl || groupMeta.groupUrl,
      groupId: groupMeta.groupId,
      authorName,
      postedAt: parseRelativeTimestamp(timeText),
      capturedAt: formatTaiwanIso(new Date()),
      rawText,
      textHash: simpleHash(rawText),
    };
  }

  function sendProgress(payload) {
    try {
      chrome.runtime.sendMessage({ type: 'SCRAPE_PROGRESS', ...payload });
    } catch {
      // Popup 關閉時忽略
    }
  }

  async function runScrape(options = {}) {
    if (isRunning) {
      return { ok: false, error: '目前已有抓取任務執行中' };
    }

    isRunning = true;
    shouldStop = false;

    const maxPosts = Math.min(Math.max(Number(options.maxPosts) || 40, 5), 150);
    const stopOnKnown = options.stopOnKnown !== false;
    const knownHashes = new Set(Array.isArray(options.knownHashes) ? options.knownHashes : []);
    const groupMeta = getGroupMeta();

    const collected = new Map();
    let consecutiveKnown = 0;
    let stagnantRounds = 0;
    let lastCount = 0;
    let stopReason = 'completed';

    try {
      sendProgress({
        phase: 'scraping',
        collectedCount: 0,
        maxPosts,
        message: '開始掃描目前畫面貼文...',
      });

      for (let round = 0; round < 60; round += 1) {
        if (shouldStop) {
          stopReason = 'stopped_by_user';
          break;
        }

        const articles = getTopLevelArticles();
        for (const article of articles) {
          if (shouldStop) {
            stopReason = 'stopped_by_user';
            break;
          }

          await expandSeeMore(article);
          const item = extractArticleData(article, groupMeta);
          if (!item) continue;

          if (!collected.has(item.postKey)) {
            collected.set(item.postKey, item);

            if (stopOnKnown && knownHashes.has(item.textHash)) {
              consecutiveKnown += 1;
            } else {
              consecutiveKnown = 0;
            }

            sendProgress({
              phase: 'scraping',
              collectedCount: collected.size,
              maxPosts,
              message: `已收集 ${collected.size} / ${maxPosts} 篇貼文...`,
            });

            if (collected.size >= maxPosts) {
              stopReason = 'reached_max_posts';
              break;
            }
            if (stopOnKnown && consecutiveKnown >= 5) {
              stopReason = 'reached_known_posts';
              break;
            }
          }
        }

        if (
          shouldStop
          || collected.size >= maxPosts
          || (stopOnKnown && consecutiveKnown >= 5)
        ) {
          break;
        }

        if (collected.size === lastCount) {
          stagnantRounds += 1;
          if (stagnantRounds >= 4) {
            stopReason = 'end_of_feed';
            break;
          }
        } else {
          stagnantRounds = 0;
          lastCount = collected.size;
        }

        // 擬人化捲動與隨機等待
        const deltaY = Math.floor(window.innerHeight * (0.78 + Math.random() * 0.35));
        window.scrollBy({ top: deltaY, behavior: 'smooth' });
        await sleep(randomBetween(900, 1650));
      }

      const posts = Array.from(collected.values());
      return {
        ok: true,
        stopReason,
        groupMeta,
        posts,
      };
    } catch (err) {
      return { ok: false, error: err.message || '抓取過程中發生未知錯誤' };
    } finally {
      isRunning = false;
      shouldStop = false;
    }
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || !message.type) return false;

    if (message.type === 'PING_SCRAPER') {
      sendResponse({ ok: true, isRunning, groupMeta: getGroupMeta() });
      return false;
    }

    if (message.type === 'STOP_SCRAPE') {
      shouldStop = true;
      sendResponse({ ok: true });
      return false;
    }

    if (message.type === 'START_SCRAPE') {
      runScrape(message.options || {}).then((result) => sendResponse(result));
      return true;
    }

    return false;
  });
})();
