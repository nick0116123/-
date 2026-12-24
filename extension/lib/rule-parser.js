/**
 * 台灣／台南羽球臨打 FB 貼文規則解析引擎（Track 1 — 0 元免金鑰）
 *
 * 設計重點：
 * 1. 自動偵測並濾除賣拍、穿線、代購等非臨打貼文。
 * 2. 支援「一篇多場次」自動拆分成多筆獨立場次，並繼承共同球館、費用、程度與聯絡資訊。
 * 3. 以貼文發布時間（UTC+8）為基準推算精確日期（含 12/20、明天、本週六、下週二）。
 * 4. 整合台南球館字典，看到館名即可自動補齊行政區。
 */

import {
  addDaysIso,
  buildSessionId,
  derivePostId,
  formatTaiwanIsoTimestamp,
  getDayOfWeekFromIso,
  getTaiwanDateParts,
  simpleHash,
} from './schema.js';
import { matchTainanDistrict, matchTainanVenue } from './tainan-venues.js';

const ZH_DOW_TO_NUM = {
  日: 0,
  天: 0,
  一: 1,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
};

const NEGATIVE_POST_KEYWORDS = [
  '二手拍',
  '售拍',
  '賣拍',
  '徵球拍',
  '球拍出售',
  '代購',
  '穿線服務',
  '穿線機',
  '全新球鞋',
  '二手球鞋',
  '羽球袋出售',
  '拍包出售',
  '割愛',
  '面交寄送',
  '店到店',
  '賣貨便',
];

const POSITIVE_GAME_KEYWORDS = [
  '臨打',
  '零打',
  '徵臨打',
  '徵零打',
  '徵球友',
  '缺人',
  '缺臨打',
  '球團',
  '羽球館',
  '運動中心',
  '活動中心',
  '面場',
  '含球',
  '暢打',
  '歡樂場',
  '初級',
  '中下',
  '中級',
];

const SHUTTLE_PATTERNS = [
  { regex: /\bRSL\s*(?:NO\.?\s*)?([1-7]|經典|特級|比賽)?/i, format: (m) => (m[1] ? `RSL ${m[1].toUpperCase()}` : 'RSL') },
  { regex: /\b(?:YY|YONEX)\s*(AS[-\s]?\d+|TR|ACB[-\s]?TR|30|40|50)?/i, format: (m) => (m[1] ? `Yonex ${m[1].toUpperCase()}` : 'Yonex') },
  { regex: /(?:VICTOR|勝利)\s*(藍蓋|綠蓋|紅蓋|比賽級|黃金|Master\s*Ace|NCS|No\.?\s*\d)?/i, format: (m) => (m[1] ? `勝利 ${m[1]}` : '勝利 Victor') },
  { regex: /超力\s*(X[-\s]?\d+|750|600|500|準|隼|王者)?/i, format: (m) => (m[1] ? `超力 ${m[1]}` : '超力') },
  { regex: /極限\s*(練習球|比賽球|黃標|藍標|黑標)?/i, format: (m) => (m[1] ? `極限 ${m[1]}` : '極限') },
  { regex: /摩亞\s*(MS[-\s]?\d+|85|86|95)?/i, format: (m) => (m[1] ? `摩亞 ${m[1]}` : '摩亞') },
  { regex: /久奈司\s*(AJ[-\s]?\d+|S\d+)?/i, format: (m) => (m[1] ? `久奈司 ${m[1]}` : '久奈司') },
  { regex: /亞獅龍\s*(?:NO\.?\s*)?(\d)?/i, format: (m) => (m[1] ? `亞獅龍 No.${m[1]}` : '亞獅龍') },
  { regex: /李寧\s*(A\+?\d+|G\d+|D\d+)?/i, format: (m) => (m[1] ? `李寧 ${m[1]}` : '李寧') },
  { regex: /輝厲|FLEET\s*(?:\d+)?/i, format: (m) => m[0].trim() },
  { regex: /黑摩|黑箭|金箭|紅超力|藍蓋/i, format: (m) => m[0].trim() },
];

/**
 * 將全形數字與常見全形符號轉為半形，統一後續正則解析。
 */
export function normalizeText(text) {
  return String(text || '')
    .replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/：/g, ':')
    .replace(/～|〜|—|–|－/g, '-')
    .replace(/／/g, '/')
    .replace(/\u00a0/g, ' ')
    .replace(/\r\n/g, '\n');
}

/**
 * 判斷是否為非臨打貼文（例如二手拍交易、廣告、純問問題）。
 */
export function classifyPostRelevance(rawText) {
  const text = normalizeText(rawText);
  const negHits = NEGATIVE_POST_KEYWORDS.filter((kw) => text.includes(kw));
  const posHits = POSITIVE_GAME_KEYWORDS.filter((kw) => text.includes(kw));
  const hasTimePattern = /\b\d{1,2}\s*[:點時]\s*\d{0,2}\s*[-~到至]\s*\d{1,2}/.test(text)
    || /\b(?:0?[6-9]|1\d|2[0-3])\s*[-~]\s*(?:0?[8-9]|1\d|2[0-4])\b/.test(text);

  if (negHits.length > 0 && posHits.length === 0 && !hasTimePattern) {
    return {
      isPickupGame: false,
      reason: `疑似裝備交易或廣告（關鍵字：${negHits.slice(0, 2).join('、')}）`,
    };
  }
  if (text.trim().length < 12) {
    return { isPickupGame: false, reason: '貼文過短，缺乏臨打資訊' };
  }
  if (posHits.length === 0 && !hasTimePattern) {
    return { isPickupGame: false, reason: '未偵測到臨打或時段資訊' };
  }
  return { isPickupGame: true, reason: null };
}

/**
 * 依時間（HH:MM）歸類早／午／晚時段。
 */
export function classifyTimeSlot(startTime) {
  if (!startTime) return null;
  const hour = Number(startTime.split(':')[0]);
  if (Number.isNaN(hour)) return null;
  if (hour < 12) return 'morning';
  if (hour < 18) return 'afternoon';
  return 'evening';
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

/**
 * 解析日期字串，支援明確月/日、相對日（今天/明天/後天）與星期（本週六/下週二/週五）。
 */
export function extractDateFromSegment(text, anchorDate) {
  const anchor = getTaiwanDateParts(anchorDate);

  // 1. 完整年月日：2026/12/20、2026-12-20、2026年12月20日
  const fullMatch = text.match(/(20\d{2})\s*[-/年.]\s*(0?[1-9]|1[0-2])\s*[-/月.]\s*(0?[1-9]|[12]\d|3[01])\s*日?/);
  if (fullMatch) {
    const iso = `${fullMatch[1]}-${pad2(fullMatch[2])}-${pad2(fullMatch[3])}`;
    return { date: iso, dayOfWeek: getDayOfWeekFromIso(iso), matchedText: fullMatch[0] };
  }

  // 2. 月/日 或 月月日日：12/20、12月20日、12.20（避開價格、版本或場地比例，如 2/3場）
  const mdMatch = text.match(/(?:^|[^\d])(0?[1-9]|1[0-2])\s*(?:\/|月|\.)\s*(0?[1-9]|[12]\d|3[01])(?:\s*日|\s*[（(][一二三四五六日天][）)]|\s*(?=$|[^\d]))/);
  if (mdMatch) {
    const month = Number(mdMatch[1]);
    const day = Number(mdMatch[2]);
    // 排除像 "1.5" 或 "2.0" 等非日期寫法（當分隔符是點且天數 < 1 或出現小數脈絡）
    const isDot = mdMatch[0].includes('.');
    const looksLikeDate = !isDot || /(?:日|[（(][一二三四五六日天][）)]|週|星期|禮拜|時間|日期)/.test(text);
    if (looksLikeDate && day >= 1 && day <= 31) {
      let year = anchor.year;
      // 跨年處理：例如 12 月發文招 1 月的球
      if (anchor.month === 12 && month <= 2) {
        year += 1;
      } else if (anchor.month === 1 && month === 12) {
        year -= 1;
      }
      const iso = `${year}-${pad2(month)}-${pad2(day)}`;
      return { date: iso, dayOfWeek: getDayOfWeekFromIso(iso), matchedText: mdMatch[0].trim() };
    }
  }

  // 3. 相對日期：今天/今晚/今日、明天/明晚/明日、後天/大後天
  if (/今晚|今天|今日|今早|今午/.test(text)) {
    return { date: anchor.isoDate, dayOfWeek: anchor.dayOfWeek, matchedText: '今天' };
  }
  if (/明晚|明天|明日|明早|明午/.test(text)) {
    const iso = addDaysIso(anchor.isoDate, 1);
    return { date: iso, dayOfWeek: getDayOfWeekFromIso(iso), matchedText: '明天' };
  }
  if (/後天|後晚/.test(text)) {
    const iso = addDaysIso(anchor.isoDate, 2);
    return { date: iso, dayOfWeek: getDayOfWeekFromIso(iso), matchedText: '後天' };
  }

  // 4. 相對星期：本週六、下週二、禮拜五、星期日、週三
  const dowMatch = text.match(/(本|這|下)?(?:週|周|星期|禮拜)([一二三四五六日天])/);
  if (dowMatch) {
    const modifier = dowMatch[1] || '';
    const targetDow = ZH_DOW_TO_NUM[dowMatch[2]];
    let diff = (targetDow - anchor.dow + 7) % 7;
    if (modifier === '下') {
      diff = diff === 0 ? 7 : diff + (targetDow <= anchor.dow ? 0 : 7);
      // 更符合台灣習慣：「下週X」至少跳到下一個星期（週一起算）
      const daysToNextMonday = ((1 - anchor.dow + 7) % 7) || 7;
      const offsetFromMonday = (targetDow - 1 + 7) % 7;
      diff = daysToNextMonday + offsetFromMonday;
    }
    const iso = addDaysIso(anchor.isoDate, diff);
    return { date: iso, dayOfWeek: getDayOfWeekFromIso(iso), matchedText: dowMatch[0] };
  }

  return { date: null, dayOfWeek: null, matchedText: null };
}

/**
 * 解析起迄時間，支援：
 * - 19:00-21:00 / 19:30~21:30
 * - 1900-2100
 * - 19-21 / 14-16（帶點/時或位於時間上下文）
 * - 晚上7點-9點 / 下午2點半到4點半 / 早上8點到10點
 */
export function extractTimeFromSegment(text) {
  const periodHint = /晚上|晚間|今晚|明晚|PM/i.test(text)
    ? 'pm'
    : /下午|午後/.test(text)
      ? 'afternoon'
      : /早上|上午|早場|AM/i.test(text)
        ? 'am'
        : null;

  const adjustHour = (h, hint) => {
    let hour = Number(h);
    if ((hint === 'pm' || hint === 'afternoon') && hour >= 1 && hour <= 11) {
      hour += 12;
    }
    return hour;
  };

  // 1. HH:MM - HH:MM
  let m = text.match(/\b(\d{1,2})\s*:\s*(\d{2})\s*[-~到至]\s*(\d{1,2})\s*:\s*(\d{2})\b/);
  if (m) {
    let sh = adjustHour(m[1], periodHint);
    let eh = adjustHour(m[3], periodHint);
    if (eh < sh && eh <= 12) eh += 12;
    if (sh >= 5 && sh <= 23 && eh >= 6 && eh <= 24) {
      const startTime = `${pad2(sh)}:${m[2]}`;
      const endTime = `${pad2(eh)}:${m[4]}`;
      return { startTime, endTime, timeSlot: classifyTimeSlot(startTime) };
    }
  }

  // 2. 四位數格式：1900-2100、1430-1630
  m = text.match(/\b([01]\d|2[0-3])([03]0)\s*[-~到至]\s*([01]\d|2[0-4])([03]0)\b/);
  if (m) {
    const startTime = `${m[1]}:${m[2]}`;
    const endTime = `${m[3]}:${m[4]}`;
    return { startTime, endTime, timeSlot: classifyTimeSlot(startTime) };
  }

  // 3. 中文點／時：晚上7點半到9點半、下午2點-4點、19點-21點
  m = text.match(/(早上|上午|下午|晚上|晚間)?\s*(\d{1,2})\s*[點時](半|30分?)?\s*[-~到至]\s*(早上|上午|下午|晚上|晚間)?\s*(\d{1,2})\s*[點時]?(半|30分?)?/);
  if (m) {
    const localHint = m[1]
      ? (/晚/.test(m[1]) ? 'pm' : /下午/.test(m[1]) ? 'afternoon' : 'am')
      : periodHint;
    let sh = adjustHour(m[2], localHint);
    const sm = m[3] ? '30' : '00';
    let eh = adjustHour(m[5], localHint);
    const em = m[6] ? '30' : '00';
    if (eh < sh && eh <= 12) eh += 12;
    if (sh >= 5 && sh <= 23 && eh >= 6 && eh <= 24) {
      const startTime = `${pad2(sh)}:${sm}`;
      const endTime = `${pad2(eh)}:${em}`;
      return { startTime, endTime, timeSlot: classifyTimeSlot(startTime) };
    }
  }

  // 4. 精簡小時區間：19-21、14-16、8-10點（避開 4-7級、1-5級、180-200元）
  m = text.match(/(?:^|[^\d.])(\d{1,2})\s*[-~]\s*(\d{1,2})(?!\s*(?:級|等|人|位|名|元|塊|\$|面|月|日))/);
  if (m) {
    const rawS = Number(m[1]);
    const rawE = Number(m[2]);
    // 僅接受合理羽球時長（1~5 小時）且在常見開球時間
    let sh = adjustHour(rawS, periodHint);
    let eh = adjustHour(rawE, periodHint);
    if (eh < sh && eh <= 12) eh += 12;
    const duration = eh - sh;
    if (sh >= 6 && sh <= 22 && duration >= 1 && duration <= 5) {
      // 進一步排除像 "12-18" 日期誤判：除非出現時間關鍵字或小時 >= 13 或有早午晚提示
      const hasContext = /(?:時間|時段|點|晚|早|午|場|打球|週|星期|禮拜|\d\/\d)/.test(text);
      if (hasContext && (sh >= 6 || periodHint)) {
        const startTime = `${pad2(sh)}:00`;
        const endTime = `${pad2(eh)}:00`;
        return { startTime, endTime, timeSlot: classifyTimeSlot(startTime) };
      }
    }
  }

  // 5. 僅有早／午／晚文字提示
  if (periodHint === 'am') return { startTime: null, endTime: null, timeSlot: 'morning' };
  if (periodHint === 'afternoon') return { startTime: null, endTime: null, timeSlot: 'afternoon' };
  if (periodHint === 'pm') return { startTime: null, endTime: null, timeSlot: 'evening' };

  return { startTime: null, endTime: null, timeSlot: null };
}

/**
 * 解析球館與行政區。
 */
export function extractLocation(text, customVenues = []) {
  const venueMatch = matchTainanVenue(text, customVenues);
  const explicitDistrict = matchTainanDistrict(text);

  if (venueMatch) {
    return {
      city: '台南市',
      district: venueMatch.district || explicitDistrict || null,
      venueName: venueMatch.venueName,
      addressHint: venueMatch.addressHint,
    };
  }

  // 若不在已知字典內，嘗試從「地點：」「球館：」「場地：」欄位行擷取
  const labelMatch = text.match(/(?:地點|球館|場館|球場|地址)\s*[:：]?\s*([^\n，,（(]{2,26})/);
  let venueName = labelMatch ? labelMatch[1].trim() : null;
  if (!venueName) {
    // 嘗試抓「XX羽球館 / XX運動中心 / XX活動中心 / XX體育館」
    const genericVenue = text.match(/([\u4e00-\u9fa5A-Za-z0-9]{2,10}(?:羽球會?館|羽球場|運動休閒館|運動中心|活動中心|體育館|羽球俱樂部|打球聚會所))/);
    if (genericVenue) {
      venueName = genericVenue[1].trim();
    }
  }

  // 清理尾端雜字
  if (venueName) {
    venueName = venueName.replace(/[\s】\]]+$/g, '').replace(/^[【\[]+/, '').trim();
  }

  return {
    city: '台南市',
    district: explicitDistrict || null,
    venueName: venueName || null,
    addressHint: venueName
      ? `台南市${explicitDistrict || ''}${venueName}`
      : explicitDistrict
        ? `台南市${explicitDistrict}`
        : null,
  };
}

/**
 * 解析臨打費用（區分男女價或統一價，避免抓到季繳金額）。
 */
export function extractFee(text) {
  // 1. 男女分價：男200女180、男生220/女生180、男170$、女150$
  const mfMatch = text.match(/男生?\s*[:$]?\s*(\d{2,3})\s*(?:元|塊|\$)?\s*[/、,，\s]+\s*女生?\s*[:$]?\s*(\d{2,3})\s*(?:元|塊|\$)?/);
  if (mfMatch) {
    const feeMale = Number(mfMatch[1]);
    const feeFemale = Number(mfMatch[2]);
    if (feeMale >= 50 && feeMale <= 600 && feeFemale >= 50 && feeFemale <= 600) {
      const includesBall = /含球/.test(text) ? '（含球）' : '';
      return {
        feeMale,
        feeFemale,
        feeMin: Math.min(feeMale, feeFemale),
        feeMax: Math.max(feeMale, feeFemale),
        feeText: `男${feeMale} / 女${feeFemale}${includesBall}`,
      };
    }
  }

  // 女男順序：女160男200
  const fmMatch = text.match(/女生?\s*[:$]?\s*(\d{2,3})\s*(?:元|塊|\$)?\s*[/、,，\s]+\s*男生?\s*[:$]?\s*(\d{2,3})\s*(?:元|塊|\$)?/);
  if (fmMatch) {
    const feeFemale = Number(fmMatch[1]);
    const feeMale = Number(fmMatch[2]);
    if (feeMale >= 50 && feeMale <= 600 && feeFemale >= 50 && feeFemale <= 600) {
      const includesBall = /含球/.test(text) ? '（含球）' : '';
      return {
        feeMale,
        feeFemale,
        feeMin: Math.min(feeMale, feeFemale),
        feeMax: Math.max(feeMale, feeFemale),
        feeText: `男${feeMale} / 女${feeFemale}${includesBall}`,
      };
    }
  }

  // 2. 明確「費用 / 臨打 / 零打」欄位後的金額（優先避開季打/月打）
  const labeledFee = text.match(/(?:臨打費用?|零打費用?|費用|收費|場費|球費)\s*[:：]?\s*(?:每人|一人|均一價|皆)?\s*\$?\s*(\d{2,3})(?:\s*[-~]\s*\$?(\d{2,3}))?\s*(?:元|塊|\$|\/人)?/);
  if (labeledFee) {
    const v1 = Number(labeledFee[1]);
    const v2 = labeledFee[2] ? Number(labeledFee[2]) : v1;
    if (v1 >= 50 && v1 <= 600) {
      const includesBall = /含球/.test(text) ? '（含球）' : '';
      const rangeStr = v1 === v2 ? `$${v1}` : `$${Math.min(v1, v2)}-${Math.max(v1, v2)}`;
      return {
        feeMale: v2,
        feeFemale: v1,
        feeMin: Math.min(v1, v2),
        feeMax: Math.max(v1, v2),
        feeText: `${rangeStr}${includesBall}`,
      };
    }
  }

  // 3. 一般金額寫法：$200、200元、200/人（過濾掉季打/月費開頭）
  const lines = text.split('\n').filter((line) => !/季打|季繳|月繳|月費|球桶/.test(line));
  const cleanText = lines.join('\n');
  const genericFee = cleanText.match(/(?:\$\s*(\d{2,3})|(\d{2,3})\s*(?:元|塊|\$|\/人))/);
  if (genericFee) {
    const val = Number(genericFee[1] || genericFee[2]);
    if (val >= 50 && val <= 600) {
      const includesBall = /含球/.test(text) ? '（含球）' : '';
      return {
        feeMale: val,
        feeFemale: val,
        feeMin: val,
        feeMax: val,
        feeText: `$${val}${includesBall}`,
      };
    }
  }

  return {
    feeMale: null,
    feeFemale: null,
    feeMin: null,
    feeMax: null,
    feeText: null,
  };
}

/**
 * 依台灣羽球推廣協會 1~18 級標準分級表，將級數區間映射到 6 大篩選階段：
 * 1-3 新手｜4-5 初階｜6-7 初中階(中下)｜8-9 中階｜10-12 中進階(中上)｜13-18 高階
 */
function mapGradeRangeToTags(minGrade, maxGrade) {
  const tags = new Set();
  for (let g = minGrade; g <= maxGrade; g += 1) {
    if (g <= 3) tags.add('新手');
    else if (g <= 5) tags.add('初階');
    else if (g <= 7) tags.add('初中階');
    else if (g <= 9) tags.add('中階');
    else if (g <= 12) tags.add('中進階');
    else tags.add('高階');
  }
  return Array.from(tags);
}

/**
 * 由標準階段標籤推估協會分級表參考區間（當貼文未明寫數字級數時供參考用）。
 */
function inferGradeRangeFromTags(tags) {
  const bounds = {
    新手: [1, 3],
    初階: [4, 5],
    初中階: [6, 7],
    中階: [8, 9],
    中進階: [10, 12],
    高階: [13, 18],
  };
  let min = 99;
  let max = 0;
  for (const t of tags) {
    if (!bounds[t]) continue;
    min = Math.min(min, bounds[t][0]);
    max = Math.max(max, bounds[t][1]);
  }
  return min <= max ? [min, max] : null;
}

/**
 * 解析程度分級：
 * 1. 優先原汁原味保留貼文原本撰寫的程度描述（levelText）。
 * 2. 依台灣羽球推廣協會 1–18 級分級表建立標準階段（levelTags）與級數區間（levelGradeRange）。
 */
export function extractLevel(text) {
  const tags = new Set();
  let levelGradeRange = null;
  let levelGradeExplicit = false;

  // 1. 優先擷取貼文明確標示的「程度：...」原始文字（原汁原味保留）
  const labelMatch = text.match(/(?:程度|分級|強度|等級|球技)\s*[:：]?\s*([^\n]{2,48})/);
  let originalLevelText = labelMatch
    ? labelMatch[1]
        .replace(/^[【\[\(（\s]+/, '')
        .replace(/[，,。；;]\s*(?:缺|徵|剩|報名|費用|用球|地點).*$/, '')
        .trim()
    : '';

  // 2. 若無「程度：」標籤，嘗試抓取文內自然出現的程度片語（例如「4-7級」、「新手到初階」、「歡樂新手不爆殺」、「中下～中階」）
  if (!originalLevelText) {
    const inlinePhrase = text.match(
      /(?:Lv\.?\s*\d{1,2}\s*[-~到至]\s*\d{1,2}\s*級?|\d{1,2}\s*[-~到至]\s*\d{1,2}\s*級(?:[（(][^）)\n]{1,18}[）)])?|(?:歡樂新手|新手友善|零基礎|新手|初學|初階|初級|初上|初中階|中下|中階|中級|中進階|中上|高階|強)(?:\s*[-~到至/、]\s*(?:新手|初學|初階|初級|初上|初中階|中下|中階|中級|中進階|中上|高階|強|以上|以下|皆可|友善|不爆殺))+(?:[（(][^）)\n]{1,16}[）)])?|(?:歡迎新手|新手友善|歡樂場|不限程度|皆可))/,
    );
    if (inlinePhrase) {
      originalLevelText = inlinePhrase[0].trim();
    }
  }

  // 3. 解析台灣羽球推廣協會 1-18 級數字（如 4-7級、Lv.3~6、6~8級、8級以上）
  const gradeMatch = text.match(/(?:Lv\.?|等級|程度)?\s*(\d{1,2})\s*[-~到至]\s*(\d{1,2})\s*級/i)
    || text.match(/(?:Lv\.?)\s*(\d{1,2})\s*[-~]\s*(\d{1,2})/i);
  if (gradeMatch) {
    const g1 = Number(gradeMatch[1]);
    const g2 = Number(gradeMatch[2]);
    if (g1 >= 1 && g2 <= 18 && g1 <= g2) {
      levelGradeRange = [g1, g2];
      levelGradeExplicit = true;
      for (const t of mapGradeRangeToTags(g1, g2)) tags.add(t);
    }
  } else {
    const singleGrade = text.match(/(?:程度|等級|Lv\.?)?\s*(\d{1,2})\s*級(以上|以下)?/i);
    if (singleGrade) {
      const g = Number(singleGrade[1]);
      if (g >= 1 && g <= 18) {
        const hi = singleGrade[2] === '以上' ? Math.min(18, g + 3) : g;
        const lo = singleGrade[2] === '以下' ? Math.max(1, g - 2) : g;
        levelGradeRange = [lo, hi];
        levelGradeExplicit = true;
        for (const t of mapGradeRangeToTags(lo, hi)) tags.add(t);
      }
    }
  }

  // 4. 文字程度關鍵字對應至協會 6 階段（新手 / 初階 / 初中階 / 中階 / 中進階 / 高階）
  const searchArea = originalLevelText || text;
  if (/不限程度|皆可|歡迎新手|新手友善|歡樂|零基礎|新手/.test(searchArea)) tags.add('新手');
  if (/初級|初階|初學|系隊初|初等|初上|初進階/.test(searchArea)) tags.add('初階');
  if (/初中階|中下/.test(searchArea)) tags.add('初中階');
  if (/中級|中階|中等|(?:^|[、/~\-\s到至])中(?:$|[、/~\-\s以上下])/.test(searchArea)) tags.add('中階');
  if (/中進階|中上|進階/.test(searchArea)) tags.add('中進階');
  if (/高階|強場|強度場|校隊|甲組|乙組|體保/.test(searchArea)) tags.add('高階');

  // 若寫「初階～中階」或「中下～中上」，自動補齊中間連續階段
  const ordered = ['新手', '初階', '初中階', '中階', '中進階', '高階'];
  const indices = ordered.map((t, i) => (tags.has(t) ? i : -1)).filter((i) => i >= 0);
  if (indices.length >= 2 && /[-~到至]/.test(searchArea)) {
    const minIdx = Math.min(...indices);
    const maxIdx = Math.max(...indices);
    for (let i = minIdx; i <= maxIdx; i += 1) {
      tags.add(ordered[i]);
    }
  }

  // 若只寫「中級以上」或「初上以上」，往上補一個常見區段
  if (/以上/.test(searchArea) && indices.length === 1) {
    const idx = indices[0];
    if (idx + 1 < ordered.length) tags.add(ordered[idx + 1]);
  }

  const levelTags = ordered.filter((t) => tags.has(t));
  if (!levelGradeRange && levelTags.length > 0) {
    levelGradeRange = inferGradeRangeFromTags(levelTags);
  }

  const levelText = originalLevelText
    || (levelTags.length > 0 ? levelTags.join('～') : null);

  return {
    levelTags,
    levelGradeRange,
    levelGradeExplicit,
    levelText,
  };
}

/**
 * 辨識用球品牌與型號。
 */
export function extractShuttleBrand(text) {
  for (const { regex, format } of SHUTTLE_PATTERNS) {
    const m = text.match(regex);
    if (m) return format(m);
  }
  const labeled = text.match(/(?:用球|球種)\s*[:：]?\s*([^\n，,]{2,20})/);
  return labeled ? labeled[1].trim() : null;
}

/**
 * 解析缺額與是否已額滿。
 */
export function extractAvailability(text) {
  const isFull = /(?:已額?滿|額滿|滿團|徵滿|收滿|名額已滿|本場已滿|報名截止|已截止)/.test(text)
    && !/未滿|快滿|即將額滿|差\d+人?滿/.test(text);

  let spotsLeft = null;
  if (isFull) {
    spotsLeft = 0;
  } else {
    const spotsMatch = text.match(/(?:缺額|徵臨打|徵零打|再徵|尚缺|還缺|缺|徵|剩餘?|名額)\s*[:：]?\s*(?:約)?(\d{1,2})\s*(?:位|名|人|個)?/);
    if (spotsMatch) {
      const n = Number(spotsMatch[1]);
      if (n >= 1 && n <= 30) spotsLeft = n;
    }
  }

  // 順便抓場地數（例如 2面場、3面、限16人）
  const courtParts = [];
  const courtMatch = text.match(/(\d{1,2})\s*面(?:場|PU)?/);
  if (courtMatch) courtParts.push(`${courtMatch[1]}面場`);
  const capMatch = text.match(/(?:限|上限|滿團|共)\s*(\d{1,2})\s*人/);
  if (capMatch) courtParts.push(`限${capMatch[1]}人`);

  return {
    spotsLeft,
    isFull,
    courtInfo: courtParts.length > 0 ? courtParts.join(' / ') : null,
  };
}

/**
 * 擷取報名與聯絡方式（LINE 連結、LINE ID、留言+1 / 私訊）。
 */
export function extractContact(text) {
  const lineUrlMatch = text.match(/https?:\/\/(?:line\.me|lin\.ee)\/[^\s<>）)]+/i);
  const lineIdMatch = text.match(/(?:LINE\s*ID|Line\s*id|line|賴)\s*[:：@]?\s*(@?[A-Za-z0-9._-]{3,32})/i);

  let lineId = lineIdMatch ? lineIdMatch[1].trim() : null;
  // 排除誤抓 "line.me" 當成 ID
  if (lineId && /^me$/i.test(lineId)) lineId = null;

  const lineUrl = lineUrlMatch
    ? lineUrlMatch[0].replace(/[。，,.)）]+$/, '')
    : (lineId && !lineId.startsWith('@') ? `https://line.me/ti/p/~${encodeURIComponent(lineId)}` : null);

  const hasComment = /留言|\+1|下方|底下/.test(text);
  const hasDm = /私訊|私我|PM|密我/.test(text);

  let method = 'fb_post';
  if (lineUrl || lineId) {
    method = hasComment ? 'comment_or_line' : 'line';
  } else if (hasComment && hasDm) {
    method = 'comment_or_dm';
  } else if (hasComment) {
    method = 'comment';
  } else if (hasDm) {
    method = 'dm';
  }

  const labelNote = text.match(/(?:報名方式?|聯絡方式?)\s*[:：]?\s*([^\n]{2,45})/);
  const note = labelNote
    ? labelNote[1].trim()
    : method === 'comment_or_line'
      ? '留言 +1 或 LINE 報名'
      : method === 'line'
        ? '透過 LINE 報名'
        : method === 'comment'
          ? 'FB 原文留言 +1'
          : method === 'dm'
            ? 'FB 私訊團主報名'
            : '請至 FB 原文查看報名方式';

  return {
    method,
    lineId,
    lineUrl,
    note,
  };
}

/**
 * 偵測一篇貼文是否列出多個「日期＋時段」場次，並切分成多個場次片段。
 */
export function splitMultiSessionLines(text) {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const dateLineIndices = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const hasExplicitDate = /(?:0?[1-9]|1[0-2])\s*(?:\/|月)\s*(?:0?[1-9]|[12]\d|3[01])/.test(line)
      || /(?:本|這|下)?(?:週|周|星期|禮拜)[一二三四五六日天]/.test(line);
    const hasTime = /\d{1,2}\s*[:點時]\s*\d{0,2}\s*[-~到至]\s*\d{1,2}/.test(line)
      || /\b(?:0?[6-9]|1\d|2[0-3])\s*[-~]\s*(?:0?[8-9]|1\d|2[0-4])\b/.test(line)
      || /早場|午場|晚場|早上|下午|晚上/.test(line);

    if (hasExplicitDate && hasTime) {
      dateLineIndices.push(i);
    }
  }

  // 若偵測到 2 條以上獨立的「日期＋時段」行，拆成多個場次片段
  if (dateLineIndices.length >= 2) {
    return dateLineIndices.map((idx, pos) => {
      const nextIdx = dateLineIndices[pos + 1] ?? lines.length;
      // 若兩條日期行之間只有 0~2 行附註（例如該場次專屬缺額或球館），一併歸入該場次
      const endSlice = Math.min(nextIdx, idx + 3);
      return lines.slice(idx, endSlice).join('\n');
    });
  }

  return [text];
}

/**
 * 計算解析信心分數（0.0 ~ 1.0）與缺失欄位警示。
 */
function scoreSession(session) {
  let score = 0;
  const warnings = [];

  if (session.date) score += 0.3;
  else warnings.push('未辨識到確切日期');

  if (session.startTime) score += 0.25;
  else if (session.timeSlot) score += 0.12;
  else warnings.push('未辨識到開打時間');

  if (session.venueName && session.district) score += 0.25;
  else if (session.venueName || session.district) score += 0.15;
  else warnings.push('未辨識到球館或行政區');

  if (session.feeMin !== null) score += 0.1;
  if (session.levelTags.length > 0) score += 0.1;

  return {
    parseConfidence: Math.round(score * 100) / 100,
    parseWarnings: warnings,
  };
}

/**
 * 解析單篇原始 FB 貼文，回傳：
 * {
 *   postId, isPickupGame, skipReason, sessions: [...], needsAiEnhancement
 * }
 */
export function parseRawPost(rawPost, options = {}) {
  const rawText = String(rawPost.rawText || '').trim();
  const normalized = normalizeText(rawText);
  const customVenues = options.customVenues || [];
  const capturedAt = rawPost.capturedAt || formatTaiwanIsoTimestamp(options.now || new Date());
  const postedAt = rawPost.postedAt || capturedAt;
  const postId = rawPost.postId || derivePostId(rawPost.postUrl, rawPost.authorName, rawText);
  const textHash = simpleHash(normalized);

  const relevance = classifyPostRelevance(normalized);
  if (!relevance.isPickupGame) {
    return {
      postId,
      isPickupGame: false,
      skipReason: relevance.reason,
      sessions: [],
      needsAiEnhancement: false,
    };
  }

  // 全文共用的基礎欄位（供多場次繼承）
  const sharedLocation = extractLocation(normalized, customVenues);
  const sharedFee = extractFee(normalized);
  const sharedLevel = extractLevel(normalized);
  const sharedShuttle = extractShuttleBrand(normalized);
  const sharedContact = extractContact(normalized);
  const sharedAvailability = extractAvailability(normalized);

  const segments = splitMultiSessionLines(normalized);
  const sessions = [];

  segments.forEach((segment, idx) => {
    const isMulti = segments.length > 1;
    const dateInfo = extractDateFromSegment(segment, postedAt);
    const timeInfo = extractTimeFromSegment(segment);
    const segLocation = isMulti ? extractLocation(segment, customVenues) : sharedLocation;
    const segFee = isMulti ? extractFee(segment) : sharedFee;
    const segLevel = isMulti ? extractLevel(segment) : sharedLevel;
    const segAvail = isMulti ? extractAvailability(segment) : sharedAvailability;

    const finalDate = dateInfo.date || (!isMulti ? extractDateFromSegment(normalized, postedAt).date : null);
    const finalDow = dateInfo.dayOfWeek || (finalDate ? getDayOfWeekFromIso(finalDate) : null);
    const finalStart = timeInfo.startTime;
    const finalEnd = timeInfo.endTime;
    const finalSlot = timeInfo.timeSlot || classifyTimeSlot(finalStart);

    const venueName = segLocation.venueName || sharedLocation.venueName;
    const district = segLocation.district || sharedLocation.district;
    const addressHint = segLocation.addressHint || sharedLocation.addressHint;

    const feeMin = segFee.feeMin ?? sharedFee.feeMin;
    const feeMax = segFee.feeMax ?? sharedFee.feeMax;
    const feeMale = segFee.feeMale ?? sharedFee.feeMale;
    const feeFemale = segFee.feeFemale ?? sharedFee.feeFemale;
    const feeText = segFee.feeText || sharedFee.feeText;

    const levelTags = segLevel.levelTags.length > 0 ? segLevel.levelTags : sharedLevel.levelTags;
    const levelGradeRange = segLevel.levelGradeRange || sharedLevel.levelGradeRange;
    const levelGradeExplicit = segLevel.levelText ? segLevel.levelGradeExplicit : sharedLevel.levelGradeExplicit;
    const levelText = segLevel.levelText || sharedLevel.levelText;

    const isFull = isMulti ? segAvail.isFull : sharedAvailability.isFull;
    const spotsLeft = isMulti
      ? (segAvail.isFull ? 0 : segAvail.spotsLeft ?? sharedAvailability.spotsLeft)
      : sharedAvailability.spotsLeft;
    const courtInfo = segAvail.courtInfo || sharedAvailability.courtInfo;

    const session = {
      sessionId: buildSessionId(postId, finalDate, finalStart, idx),
      postId,
      postUrl: rawPost.postUrl || null,
      groupId: rawPost.groupId || 'default-group',
      authorName: rawPost.authorName || '社團球友',
      postedAt,
      capturedAt,
      textHash,

      date: finalDate,
      dayOfWeek: finalDow,
      startTime: finalStart,
      endTime: finalEnd,
      timeSlot: finalSlot,

      city: '台南市',
      district,
      venueName,
      addressHint,

      feeMale,
      feeFemale,
      feeMin,
      feeMax,
      feeText,

      shuttleBrand: sharedShuttle,
      levelTags,
      levelGradeRange,
      levelGradeExplicit: Boolean(levelGradeExplicit),
      levelText,

      spotsLeft,
      isFull,
      courtInfo,

      contact: sharedContact,

      rawText,
      parseSource: 'rule',
      parseConfidence: 0,
      parseWarnings: [],
    };

    const scored = scoreSession(session);
    session.parseConfidence = scored.parseConfidence;
    session.parseWarnings = scored.parseWarnings;
    sessions.push(session);
  });

  const minConfidence = sessions.reduce((min, s) => Math.min(min, s.parseConfidence), 1);
  const needsAiEnhancement = minConfidence < 0.75 || sessions.length === 0;

  return {
    postId,
    isPickupGame: true,
    skipReason: null,
    sessions,
    needsAiEnhancement,
  };
}
