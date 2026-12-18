/**
 * Facebook 社團頁面 DOM 擷取腳本（Content Script）
 *
 * 支援 2025/2026 新版 Facebook Comet 社團 DOM 結構：
 * 1. 多策略貼文節點偵測：[role="feed"] 直接子節點、[aria-posinset]、
 *    [data-ad-rendering-role="story_message"] 反查外層卡片、以及傳統 [role="article"]。
 * 2. 自動點擊「查看更多 / See more」展開折疊長文，排除留言區與發文框。
 * 3. 擬人化隨機延遲捲動，支援隨時停止並回傳診斷資訊。
 */

(() => {
  if (window.__TAINAN_BADMINTON_SCRAPER_LOADED__) return;
  window.__TAINAN_BADMINTON_SCRAPER_LOADED__ = true;

  let isRunning = false;
  let shouldStop = false;

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const randomBetween = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;

  const MESSAGE_SELECTOR = [
    '[data-ad-rendering-role="story_message"]',
    '[data-ad-preview="message"]',
    '[data-ad-comet-preview="message"]',
  ].join(', ');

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

    const minMatch = text.match(/(\d+)\s*(?:分鐘|分|m\b|min)/i);
    if (minMatch) return formatTaiwanIso(new Date(now.getTime() - Number(minMatch[1]) * 60 * 1000));

    const hrMatch = text.match(/(\d+)\s*(?:小時|時|h\b|hr)/i);
    if (hrMatch) return formatTaiwanIso(new Date(now.getTime() - Number(hrMatch[1]) * 3600 * 1000));

    const dayMatch = text.match(/(\d+)\s*(?:天|日|d\b)/i);
    if (dayMatch) return formatTaiwanIso(new Date(now.getTime() - Number(dayMatch[1]) * 86400 * 1000));

    if (/昨天|yesterday/i.test(text)) {
      return formatTaiwanIso(new Date(now.getTime() - 86400 * 1000));
    }

    const mdMatch = text.match(/(\d{1,2})\s*月\s*(\d{1,2})\s*日/);
    if (mdMatch) {
      const year = now.getFullYear();
      const d = new Date(year, Number(mdMatch[1]) - 1, Number(mdMatch[2]), 12, 0, 0);
      return formatTaiwanIso(d);
    }

    return formatTaiwanIso(now);
  }

  function isCommentNode(el) {
    if (!el || !el.closest) return false;
    const commentContainer = el.closest(
      '[aria-label*="留言"], [aria-label*="Comment"], [aria-label*="回覆"], [aria-label*="Reply"]',
    );
    if (!commentContainer) return false;
    // 排除整個貼文外層按鈕誤判，僅視為留言容器（通常是 article 或 ul/li）
    const role = commentContainer.getAttribute('role');
    return role === 'article' || commentContainer.tagName === 'UL' || commentContainer.tagName === 'FORM';
  }

  function looksLikePostCard(el) {
    if (!el || el.nodeType !== 1) return false;
    // 排除留言節點與發文輸入框
    const aria = el.getAttribute('aria-label') || '';
    if (/留言|Comment|回覆|Reply/i.test(aria) && el.getAttribute('role') === 'article') return false;
    if (el.querySelector('[role="textbox"][aria-label*="建立"], [role="textbox"][aria-label*="貼文"]')) {
      if (!el.querySelector(MESSAGE_SELECTOR)) return false;
    }

    const textLen = (el.innerText || '').trim().length;
    if (textLen < 20) return false;

    if (el.querySelector(MESSAGE_SELECTOR)) return true;
    if (el.querySelector('a[href*="/posts/"], a[href*="/permalink/"], a[href*="multi_permalinks"]')) return true;
    if (el.querySelector('[aria-label="讚"], [aria-label="Like"], [aria-label="留言"], [aria-label="Leave a comment"]')) {
      return true;
    }
    return false;
  }

  /**
   * 多策略偵測目前畫面上的所有社團貼文卡片（排除留言區與重複包覆節點）。
   */
  function getPostCards() {
    const main = document.querySelector('[role="main"]') || document.body;
    const feeds = Array.from(main.querySelectorAll('[role="feed"]'));
    const candidateSet = new Set();

    // 策略 1：從所有 story_message / ad-preview 內文節點反查所屬貼文卡片（最抗改版）
    const msgNodes = Array.from(main.querySelectorAll(MESSAGE_SELECTOR));
    for (const msg of msgNodes) {
      if (isCommentNode(msg)) continue;
      let card = msg.closest('[aria-posinset]') || msg.closest('[role="article"]');
      if (!card) {
        // 往外找到作為 [role="feed"] 直接子節點的卡片容器
        let cur = msg;
        while (cur && cur.parentElement && cur.parentElement !== main && cur.parentElement !== document.body) {
          if (cur.parentElement.getAttribute('role') === 'feed') {
            card = cur;
            break;
          }
          cur = cur.parentElement;
        }
      }
      // 如果不在 feed 內（例如精選貼文），往上找含讚/留言按鈕的區塊
      if (!card) {
        let cur = msg.parentElement;
        for (let depth = 0; depth < 8 && cur && cur !== main; depth += 1) {
          if (cur.querySelector('[aria-label="讚"], [aria-label="Like"], a[href*="/posts/"], a[href*="/permalink/"]')) {
            card = cur;
            break;
          }
          cur = cur.parentElement;
        }
      }
      if (card) candidateSet.add(card);
    }

    // 策略 2：[role="feed"] 的直接子節點（2025/2026 Comet 社團主流結構）
    for (const feed of feeds) {
      for (const child of Array.from(feed.children)) {
        if (looksLikePostCard(child)) {
          candidateSet.add(child);
        }
      }
    }

    // 策略 3：[aria-posinset] 節點
    for (const node of Array.from(main.querySelectorAll('[aria-posinset]'))) {
      if (looksLikePostCard(node)) {
        candidateSet.add(node);
      }
    }

    // 策略 4：傳統頂層 [role="article"]
    for (const art of Array.from(main.querySelectorAll('[role="article"]'))) {
      if (art.parentElement?.closest('[role="article"]')) continue;
      if (looksLikePostCard(art)) {
        candidateSet.add(art);
      }
    }

    // 去除互相包含的重複外層（若 A 包含 B 且兩者皆在集合內，僅保留較精準的單一貼文卡片）
    const candidates = Array.from(candidateSet);
    return candidates.filter((el) => {
      // 保留不包含其他候選卡片的節點，但若該節點是 feed 直接子元素且內層只有一個子候選，優先留 feed 子元素（較完整含作者與連結）
      const containedOthers = candidates.filter((other) => other !== el && el.contains(other));
      if (containedOthers.length === 0) {
        const outerFeedChild = candidates.find(
          (other) => other !== el && other.contains(el) && other.parentElement?.getAttribute('role') === 'feed',
        );
        return !outerFeedChild;
      }
      return containedOthers.length === 1 && el.parentElement?.getAttribute('role') === 'feed';
    });
  }

  /**
   * 嘗試展開貼文內的「查看更多 / See more」按鈕（僅限主文區，不點留言區）。
   */
  async function expandSeeMore(card) {
    const scope = card.querySelector(MESSAGE_SELECTOR) || card;
    const candidates = Array.from(scope.querySelectorAll('div[role="button"], span[role="button"]'));
    let clicked = false;
    for (const btn of candidates) {
      if (isCommentNode(btn)) continue;
      const text = (btn.innerText || '').trim();
      if (/^(查看更多|顯示更多|See more|…\s*查看更多)$/i.test(text)) {
        try {
          btn.click();
          clicked = true;
        } catch {
          // 忽略不可點擊節點
        }
      }
    }
    if (clicked) {
      await sleep(260);
    }
  }

  /**
   * 從單一貼文卡片擷取網址、作者、發文時間與完整主文。
   */
  function extractCardData(card, groupMeta) {
    // 1. 貼文連結與時間文字
    const links = Array.from(card.querySelectorAll('a[href]'));
    let postUrl = null;
    let timeText = '';

    for (const a of links) {
      if (isCommentNode(a)) continue;
      const href = a.getAttribute('href') || '';
      if (/\/posts\/|\/permalink\/|multi_permalinks=|story_fbid=/i.test(href)) {
        postUrl = cleanFbUrl(href);
        const label = a.getAttribute('aria-label') || a.innerText || '';
        if (label && label.length < 40) timeText = label.trim();
        break;
      }
    }

    // 備援抓時間文字（當連結尚未展開為 /posts/ 時）
    if (!timeText) {
      for (const a of links) {
        if (isCommentNode(a)) continue;
        const t = (a.getAttribute('aria-label') || a.innerText || '').trim();
        if (/^(?:\d+\s*(?:分鐘|小時|天|分|時|m|h|d)|昨天|\d{1,2}月\d{1,2}日)/i.test(t)) {
          timeText = t;
          const href = a.getAttribute('href') || '';
          if (!postUrl && href && href !== '#' && href.includes('/groups/')) {
            postUrl = cleanFbUrl(href);
          }
          break;
        }
      }
    }

    // 2. 作者名稱
    let authorName = '社團球友';
    const headerCandidates = card.querySelectorAll(
      '[data-ad-rendering-role="profile_name"] a, [data-ad-rendering-role="profile_name"] span, h2 a, h3 a, h4 a, strong a, h2 span, h3 span',
    );
    for (const node of headerCandidates) {
      if (isCommentNode(node)) continue;
      const t = (node.innerText || '').trim();
      if (
        t
        && t.length >= 1
        && t.length <= 40
        && !/^(讚|留言|分享|查看更多|追蹤|加入|公開社團|精選)$/i.test(t)
      ) {
        authorName = t;
        break;
      }
    }

    // 3. 主貼文內容（優先讀 Facebook story_message / message 容器）
    let rawText = '';
    const msgNodes = Array.from(card.querySelectorAll(MESSAGE_SELECTOR)).filter(
      (n) => !isCommentNode(n),
    );
    if (msgNodes.length > 0) {
      rawText = msgNodes
        .map((n) => (n.innerText || '').trim())
        .filter(Boolean)
        .join('\n')
        .trim();
    }

    // 若無 message 容器（例如純背景色短貼文或改版容器），退回掃描非留言區 dir="auto"
    if (!rawText || rawText.length < 10) {
      const blocks = Array.from(card.querySelectorAll('div[dir="auto"], span[dir="auto"]'))
        .filter((el) => {
          if (isCommentNode(el)) return false;
          if (el.closest('form, [role="textbox"]')) return false;
          if (el.closest('[data-ad-rendering-role="profile_name"]')) return false;
          if (el.parentElement?.closest('div[dir="auto"]')) return false;
          return true;
        })
        .map((el) => (el.innerText || '').trim())
        .filter(
          (t) =>
            t.length >= 6
            && t !== authorName
            && !/^(讚|留言|分享|全部留言|最相關|回覆|寫留言|傳送|查看更多|顯示較少|\d+\s*則留言|\d+\s*次分享)$/i.test(t),
        );

      // 去除重複段落
      const uniqueBlocks = Array.from(new Set(blocks));
      rawText = uniqueBlocks.join('\n').trim();
    }

    if (!rawText || rawText.length < 10) return null;

    rawText = rawText.replace(/\n?(查看更多|顯示較少|See more|See less)\s*$/i, '').trim();

    const textHash = simpleHash(rawText);
    const postKey = postUrl || `${authorName}|${simpleHash(rawText.slice(0, 80))}`;
    return {
      postKey,
      postUrl: postUrl || groupMeta.groupUrl,
      groupId: groupMeta.groupId,
      authorName,
      postedAt: parseRelativeTimestamp(timeText),
      capturedAt: formatTaiwanIso(new Date()),
      rawText,
      textHash,
    };
  }

  function collectDomDiagnostics() {
    const main = document.querySelector('[role="main"]') || document.body;
    return {
      url: window.location.href.split('?')[0],
      feeds: main.querySelectorAll('[role="feed"]').length,
      feedChildren: main.querySelectorAll('[role="feed"] > div').length,
      msgNodes: main.querySelectorAll(MESSAGE_SELECTOR).length,
      posinsets: main.querySelectorAll('[aria-posinset]').length,
      articles: main.querySelectorAll('[role="article"]').length,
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

      for (let round = 0; round < 65; round += 1) {
        if (shouldStop) {
          stopReason = 'stopped_by_user';
          break;
        }

        const cards = getPostCards();
        for (const card of cards) {
          if (shouldStop) {
            stopReason = 'stopped_by_user';
            break;
          }

          await expandSeeMore(card);
          const item = extractCardData(card, groupMeta);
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
          if (stagnantRounds >= 5) {
            stopReason = 'end_of_feed';
            break;
          }
        } else {
          stagnantRounds = 0;
          lastCount = collected.size;
        }

        // 擬人化捲動與隨機等待，讓 FB 懶載入有足夠時間渲染新貼文
        const deltaY = Math.floor(window.innerHeight * (0.78 + Math.random() * 0.32));
        window.scrollBy({ top: deltaY, behavior: 'smooth' });
        await sleep(randomBetween(1050, 1750));
      }

      const posts = Array.from(collected.values());
      return {
        ok: true,
        stopReason,
        groupMeta,
        posts,
        diagnostics: collectDomDiagnostics(),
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
      sendResponse({ ok: true, isRunning, groupMeta: getGroupMeta(), diagnostics: collectDomDiagnostics() });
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
