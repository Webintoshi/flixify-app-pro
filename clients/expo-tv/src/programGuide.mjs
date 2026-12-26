import {artwork} from './catalog.mjs';

const label = (text, limit) => typeof text === 'string' && text.length <= limit
  ? text.replace(/[\x00-\x1f\x7f-\x9f\u202a-\u202e]/g,' ').replace(/\s+/g,' ').trim() : '';

export function programs(raw, id) {
  const listings = raw?.channels?.[id];
  if (!Array.isArray(listings)) return [];
  const byTime = new Map();
  for (const entry of listings.slice(0,64)) {
    const {start,end} = entry || {};
    const title = label(entry?.title,512);
    if (!title || !Number.isSafeInteger(start) || !Number.isSafeInteger(end) ||
        start < 0 || end <= start || end > 8640000000000000 || byTime.has(start)) continue;
    byTime.set(start, {title, start, end, art: artwork(entry.cover) || artwork(entry.image),
      description: label(entry.description,8192)});
  }
  const rows = [...byTime.values()].sort((a,b) => a.start - b.start);
  for (let i=1; i<rows.length; i++) rows[i-1].end=Math.min(rows[i-1].end,rows[i].start);
  return rows;
}

export function onAir(rows, time) {
  if (!rows?.length) return undefined;
  const current = rows.find(row => row.start <= time && time < row.end);
  if (!current) return undefined;
  const next = rows.find(row => row.start >= current.end);
  return {...current, now: current.title, next: next?.title, nextStart: next?.start};
}

export function clock(ms) {
  const date = new Date(ms);
  return [date.getHours(), date.getMinutes()].map(n => String(n).padStart(2, '0')).join('.');
}

// Home is a preview of the line-up, never the player's channel list.
export function homeWindow(channels, anchor) {
  const at = anchor ? channels.findIndex(item => item.id === anchor) : 0;
  const start = at >= 14 ? Math.min(at, channels.length - 14) : 0;
  return channels.slice(start, start + 14);
}

export function recentLineup(channels, ids) {
  const byId = new Map(channels.map(row => [row.id, row]));
  return ids.map(id => byId.get(id)).filter(Boolean).slice(0, 8);
}
