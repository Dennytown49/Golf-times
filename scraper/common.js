// Shared helpers for all scrapers.

export const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

/** "10:20 AM" -> minutes after midnight */
export function toMinutes(text) {
  const m = /(\d{1,2}):(\d{2})\s*([AP])\.?M/i.exec(text);
  if (!m) return null;
  let h = Number(m[1]) % 12;
  if (m[3].toUpperCase() === 'P') h += 12;
  return h * 60 + Number(m[2]);
}

/** Local Denver date (YYYY-MM-DD) `offset` days from today. */
export function denverDate(offset = 0) {
  const now = new Date(Date.now() + offset * 86400000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Denver' }).format(now);
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
