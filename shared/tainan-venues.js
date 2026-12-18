/**
 * 台南市行政區與常見羽球館對照字典
 * 支援長詞優先比對，並可合併使用者自訂的球館對照表。
 */

export const TAINAN_DISTRICTS = [
  '永康區',
  '東區',
  '仁德區',
  '北區',
  '南區',
  '中西區',
  '安平區',
  '安南區',
  '新市區',
  '善化區',
  '歸仁區',
  '安定區',
  '關廟區',
  '新營區',
  '佳里區',
  '麻豆區',
  '新化區',
  '西港區',
  '七股區',
  '官田區',
  '柳營區',
  '鹽水區',
  '白河區',
  '學甲區',
  '玉井區',
];

/**
 * 內建台南市熱門羽球館資料庫（皆核對實際行政區）
 * aliases 涵蓋 FB 貼文常見簡稱與別名。
 */
export const TAINAN_VENUES = [
  // 永康區
  {
    name: '勁拍羽球館',
    district: '永康區',
    address: '台南市永康區中正南路378-2號2樓',
    aliases: ['勁拍羽球館', '勁拍羽球', '勁拍'],
  },
  {
    name: '羽潮羽球館永康VIP館',
    district: '永康區',
    address: '台南市永康區正南二街110號',
    aliases: ['羽潮永康VIP', '羽潮VIP', '永康VIP館', '羽潮羽球館永康VIP館'],
  },
  {
    name: '羽潮羽球館永康館',
    district: '永康區',
    address: '台南市永康區',
    aliases: ['羽潮羽球館永康館', '羽潮永康館', '永康羽潮', '羽潮永康'],
  },
  {
    name: '星羽運動休閒館',
    district: '永康區',
    address: '台南市永康區中山北路',
    aliases: ['星羽運動休閒館', '星羽羽球館', '星羽'],
  },
  {
    name: '千翔羽球館',
    district: '永康區',
    address: '台南市永康區中正二街500號',
    aliases: ['千翔羽球館', '千翔羽球', '千翔'],
  },
  {
    name: '裕興羽球館',
    district: '永康區',
    address: '台南市永康區南興路48巷46號',
    aliases: ['裕興羽球館', '裕興羽球', '裕興'],
  },
  {
    name: '嘉世羽球永康館',
    district: '永康區',
    address: '台南市永康區高速一街二段378巷2號',
    aliases: ['嘉世羽球永康館', '嘉世永康館', '嘉世羽球-永康館', 'Just Badminton', '嘉世永康'],
  },
  {
    name: '騰躍羽球訓練館永康大灣館',
    district: '永康區',
    address: '台南市永康區大灣',
    aliases: ['騰躍羽球訓練館-永康大灣館', '騰躍大灣館', '騰躍永康館', '大灣羽球館', '騰躍大灣'],
  },
  {
    name: '鹿角俱樂部羽球場',
    district: '永康區',
    address: '台南市永康區',
    aliases: ['鹿角俱樂部羽球場', '鹿角俱樂部', '鹿角羽球'],
  },
  {
    name: '台南高工羽球場',
    district: '永康區',
    address: '台南市永康區中山南路193號',
    aliases: ['台南高工', '臺南高工', '南工'],
  },

  // 仁德區
  {
    name: '飛迅羽球仁德旗艦館',
    district: '仁德區',
    address: '台南市仁德區林頂街61號',
    aliases: ['飛迅羽球仁德旗艦館', '飛迅仁德旗艦館', '飛迅仁德館', '仁德飛迅', '飛迅仁德'],
  },
  {
    name: '太子羽球館',
    district: '仁德區',
    address: '台南市仁德區太子路8巷17-1號',
    aliases: ['太子羽球館', '太子羽球', '太子館'],
  },
  {
    name: '藏龍羽球概念館',
    district: '仁德區',
    address: '台南市仁德區中山路50號',
    aliases: ['藏龍羽球概念館', '藏龍概念館', '藏龍仁德館', '仁德藏龍', '藏龍羽球-概念館'],
  },
  {
    name: '艾傑國際羽球會館',
    district: '仁德區',
    address: '台南市仁德區文華路二段1276號',
    aliases: ['艾傑國際羽球會館', '艾傑羽球會館', '艾傑羽球館', '艾傑羽球', '艾傑'],
  },
  {
    name: '羽潮羽球館仁德館',
    district: '仁德區',
    address: '台南市仁德區',
    aliases: ['羽潮羽球館仁德館', '羽潮仁德館', '仁德羽潮', '羽潮仁德'],
  },
  {
    name: '鷹揚羽球館',
    district: '仁德區',
    address: '台南市仁德區',
    aliases: ['鷹揚羽球館', '鷹揚羽球', '鷹揚'],
  },
  {
    name: '華中羽球館',
    district: '仁德區',
    address: '台南市仁德區',
    aliases: ['華中羽球館', '華中羽球', '華中'],
  },

  // 東區
  {
    name: '博鴻羽球館',
    district: '東區',
    address: '台南市東區東光路一段100號',
    aliases: ['博鴻羽球館', '博鴻羽球', '博鴻'],
  },
  {
    name: '中愛羽球館',
    district: '東區',
    address: '台南市東區裕豐街214巷',
    aliases: ['中愛羽球館', '中愛羽球', '中愛'],
  },
  {
    name: '德光羽球館',
    district: '東區',
    address: '台南市東區',
    aliases: ['德光羽球館', '德光中學', '德光羽球'],
  },
  {
    name: '成功大學中正堂',
    district: '東區',
    address: '台南市東區大學路1號',
    aliases: ['成大中正堂', '成功大學中正堂', '成大羽球場', '成大新體育館', '成功大學'],
  },
  {
    name: '關聖里活動中心',
    district: '東區',
    address: '台南市東區裕孝路',
    aliases: ['關聖里活動中心', '關聖里球場', '關聖里'],
  },

  // 北區
  {
    name: '順天羽球館',
    district: '北區',
    address: '台南市北區北成路271號',
    aliases: ['順天羽球館', '順天羽球', '順天'],
  },
  {
    name: '和緯羽球館',
    district: '北區',
    address: '台南市北區和緯路三段303巷30號',
    aliases: ['和緯羽球館', '和緯羽球', '和緯'],
  },
  {
    name: '飛迅羽球練習場（北區館）',
    district: '北區',
    address: '台南市北區中華北路一段203巷27-1號',
    aliases: ['飛迅羽球練習場', '飛迅北區館', '北區飛迅', '飛迅北區'],
  },

  // 南區
  {
    name: '台南市立羽球館',
    district: '南區',
    address: '台南市南區體育路10-9號',
    aliases: ['臺南市立羽球館', '台南市立羽球館', '市立羽球館', '台南市羽球館', '市羽'],
  },
  {
    name: '大河羽球館',
    district: '南區',
    address: '台南市南區新義路16號',
    aliases: ['大河羽球館', '大河羽球', '大河'],
  },
  {
    name: '羽潮南區旗艦店',
    district: '南區',
    address: '台南市南區',
    aliases: ['羽潮羽球運動休閒館-南區旗艦店', '羽潮南區旗艦店', '羽潮南區館', '南區羽潮', '羽潮南區'],
  },
  {
    name: '南商運動生活館',
    district: '南區',
    address: '台南市南區健康路一段327號',
    aliases: ['南商運動生活館', '台南高商', '臺南高商', '南商'],
  },

  // 中西區
  {
    name: '永華國民運動中心',
    district: '中西區',
    address: '台南市中西區中華西路二段30號',
    aliases: ['臺南市永華國民運動中心', '台南市永華國民運動中心', '永華國民運動中心', '永華運動中心', '永華運中'],
  },
  {
    name: '小西門里活動中心',
    district: '中西區',
    address: '台南市中西區府緯街4巷6號',
    aliases: ['小西門里活動中心', '小西門里'],
  },
  {
    name: '台南大學羽球場',
    district: '中西區',
    address: '台南市中西區樹林街二段33號',
    aliases: ['臺南大學', '台南大學', '南大羽球場'],
  },

  // 安平區
  {
    name: '超強羽球館',
    district: '安平區',
    address: '台南市安平區府平路386巷35號',
    aliases: ['超強羽球館', '超強羽球', '超強'],
  },
  {
    name: '金城羽球館',
    district: '安平區',
    address: '台南市安平區光州路36號',
    aliases: ['金城羽球館', '金成羽球館', '金城羽球', '金城'],
  },

  // 安南區
  {
    name: '北安羽球會館',
    district: '安南區',
    address: '台南市安南區北安路三段181巷1號',
    aliases: ['北安羽球會館', '北安羽球館', '北安羽球', '北安館'],
  },
  {
    name: '翔友羽球館',
    district: '安南區',
    address: '台南市安南區北安路二段538號',
    aliases: ['翔友羽球館', '翔友羽球', '翔友'],
  },
  {
    name: '海佃羽球俱樂部',
    district: '安南區',
    address: '台南市安南區',
    aliases: ['海佃羽球俱樂部', '海佃羽球', '海佃'],
  },

  // 新市區
  {
    name: '新力羽球南科館',
    district: '新市區',
    address: '台南市新市區陽光大道20號',
    aliases: ['新力羽球南科館', '南科新力羽球館', '南科新力', '新力羽球', '新力館'],
  },
  {
    name: '羽潮新市館',
    district: '新市區',
    address: '台南市新市區',
    aliases: ['羽潮羽球運動休閒館新市館', '羽潮新市館', '新市羽潮', '羽潮新市'],
  },

  // 安定區
  {
    name: '藏龍羽球南定館',
    district: '安定區',
    address: '台南市安定區中崙176-6號',
    aliases: ['藏龍羽球南定館', '藏龍南定館', '藏龍安定館', '南定館'],
  },
  {
    name: '凱勝綜合運動中心',
    district: '安定區',
    address: '台南市安定區332之35號',
    aliases: ['凱勝綜合運動中心', '凱勝羽球館', '凱勝運動中心', '凱勝'],
  },

  // 歸仁區
  {
    name: '騰躍羽球訓練館歸仁館',
    district: '歸仁區',
    address: '台南市歸仁區成功路二段290號之1',
    aliases: ['騰躍羽球訓練館-歸仁館', '騰躍歸仁館', '歸仁騰躍', '騰躍歸仁'],
  },
  {
    name: '新豐高中活動中心',
    district: '歸仁區',
    address: '台南市歸仁區',
    aliases: ['新豐高中學生活動中心', '新豐高中'],
  },

  // 關廟區
  {
    name: '關廟達陣羽球館',
    district: '關廟區',
    address: '台南市關廟區和平路246號',
    aliases: ['關廟達陣羽球館', '達陣羽球館', '關廟達陣'],
  },

  // 新營區
  {
    name: '嘉世羽球新營館',
    district: '新營區',
    address: '台南市新營區',
    aliases: ['嘉世羽球-新營館', '嘉世羽球新營館', '嘉世新營館', '嘉世新營'],
  },

  // 麻豆區
  {
    name: '麻豆國中體育館',
    district: '麻豆區',
    address: '台南市麻豆區',
    aliases: ['麻豆國民中學', '麻豆國中'],
  },
];

/**
 * 依長度由長到短排序別名，避免短關鍵字搶先誤判（例如「羽潮永康館」應先於「永康」）。
 */
export function buildVenueMatcher(customVenues = []) {
  const merged = [...customVenues, ...TAINAN_VENUES];
  const entries = [];
  for (const venue of merged) {
    const aliases = Array.isArray(venue.aliases) && venue.aliases.length > 0
      ? venue.aliases
      : [venue.name];
    for (const alias of aliases) {
      if (!alias || typeof alias !== 'string') continue;
      entries.push({
        alias: alias.trim(),
        aliasLower: alias.trim().toLowerCase(),
        venue,
      });
    }
  }
  entries.sort((a, b) => b.alias.length - a.alias.length);
  return entries;
}

/**
 * 從文字中比對台南行政區（含省略「區」字的常見寫法，例如「永康」「仁德」「安平」）。
 */
export function matchTainanDistrict(text) {
  if (!text) return null;
  // 先比對明確帶「區」的寫法
  for (const district of TAINAN_DISTRICTS) {
    if (text.includes(district)) {
      return district;
    }
  }
  // 再比對不帶「區」但有高度辨識度的地名（避開單字「東」「南」「北」誤判）
  const shortNames = TAINAN_DISTRICTS.filter((d) => d.length >= 3);
  for (const district of shortNames) {
    const stem = district.slice(0, -1);
    const pattern = new RegExp(`(?:台南|臺南|在|地點|球館|位在|位於|[【\\[（(,\\s]|^)${stem}`);
    if (pattern.test(text)) {
      return district;
    }
  }
  return null;
}

/**
 * 從文字中比對已知球館，回傳 { venueName, district, addressHint } 或 null。
 */
export function matchTainanVenue(text, customVenues = []) {
  if (!text) return null;
  const lower = text.toLowerCase();
  const entries = buildVenueMatcher(customVenues);
  for (const entry of entries) {
    if (lower.includes(entry.aliasLower)) {
      return {
        venueName: entry.venue.name,
        district: entry.venue.district || null,
        addressHint: entry.venue.address || `台南市${entry.venue.district || ''}${entry.venue.name}`,
      };
    }
  }
  return null;
}
