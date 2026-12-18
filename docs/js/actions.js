/**
 * 外部導向與快捷動作工具：Google 地圖、Google 日曆、LINE 複製與開啟。
 */

export function buildGoogleMapsUrl(session) {
  const query = session.addressHint
    || `台南市${session.district || ''}${session.venueName || '羽球館'}`;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

/**
 * 產生 Google 日曆新增活動連結（使用 Asia/Taipei 時區，iOS/Android 皆可直接匯入）。
 */
export function buildGoogleCalendarUrl(session) {
  const title = `🏸 羽球臨打｜${session.venueName || session.district || '台南羽球'}`;
  const location = session.addressHint || `台南市${session.district || ''}${session.venueName || ''}`;

  const detailLines = [
    session.feeText ? `費用：${session.feeText}` : null,
    session.levelText ? `程度：${session.levelText}` : null,
    session.shuttleBrand ? `用球：${session.shuttleBrand}` : null,
    session.contact?.note ? `報名：${session.contact.note}` : null,
    session.postUrl ? `FB 原文：${session.postUrl}` : null,
  ].filter(Boolean);

  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: title,
    location,
    details: detailLines.join('\n'),
    ctz: 'Asia/Taipei',
  });

  if (session.date) {
    const compactDate = session.date.replace(/-/g, '');
    if (session.startTime) {
      const startCompact = `${compactDate}T${session.startTime.replace(':', '')}00`;
      const endTimeStr = session.endTime || addTwoHours(session.startTime);
      const endCompact = `${compactDate}T${endTimeStr.replace(':', '')}00`;
      params.set('dates', `${startCompact}/${endCompact}`);
    } else {
      params.set('dates', `${compactDate}/${compactDate}`);
    }
  }

  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

function addTwoHours(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  const nextH = Math.min(23, h + 2);
  return `${String(nextH).padStart(2, '0')}:${String(m || 0).padStart(2, '0')}`;
}

export async function copyToClipboard(text) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    await navigator.clipboard.writeText(text);
    return true;
  }
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.select();
  const ok = document.execCommand('copy');
  document.body.removeChild(textarea);
  return ok;
}
