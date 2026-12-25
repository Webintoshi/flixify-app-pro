import base64 from 'base64-js';
import {artwork} from './catalog.mjs';

// Provider guide fields are base64 encoded UTF-8. Do not display the encoded
// value, trust a server-local clock string, or invent a schedule for missing data.
function text(value, limit) {
  if (typeof value !== 'string' || value.length > limit || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) return '';
  try {
    const bytes = base64.toByteArray(value);
    let escaped = '';
    for (const byte of bytes) escaped += '%' + byte.toString(16).padStart(2, '0');
    return decodeURIComponent(escaped).replace(/[\x00-\x1f\x7f]+/g, ' ').trim();
  } catch { return ''; }
}

export function programs(raw) {
  if (!Array.isArray(raw?.epg_listings) || raw.epg_listings.length > 24) return [];
  const rows = [];
  for (const entry of raw.epg_listings) {
    const start = Number(entry?.start_timestamp) * 1000;
    const end = Number(entry?.stop_timestamp ?? entry?.end_timestamp) * 1000;
    if (!(start >= 946684800000 && end <= 4102444800000 && end > start && end - start <= 86400000)) continue;
    const title = text(entry.title, 1024);
    if (title) rows.push({title, start, end, art: artwork(entry.cover) || artwork(entry.image),
      description: text(entry.description, 8192)});
  }
  return rows.sort((a, b) => a.start - b.start);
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
