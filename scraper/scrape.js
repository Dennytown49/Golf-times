// Collects open tee times from every source and writes site/data/teetimes.json.
//
//   node scraper/scrape.js            # all sources
//   ONLY=denver node scraper/scrape.js
//
// PREVIOUS_URL (optional): the live teetimes.json. If a source fails, or is skipped
// because it was checked recently, its last good results are carried over.
import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { denverDate } from './common.js';
import { scrapeDenver } from './denver.js';
import { scrapeClubProphet } from './clubprophet.js';

const DAYS = Number(process.env.DAYS || 7);

const SOURCES = [
  {
    id: 'denver',
    name: 'City of Denver Golf',
    bookUrl: 'https://app.membersports.com/tee-times/3660/4711/0',
    minAgeMinutes: 0,
    run: (browser) => scrapeDenver(browser, DAYS),
  },
  {
    id: 'westminster',
    name: 'Golf Westminster',
    bookUrl: 'https://cityofwestminster.cps.golf/onlineresweb/search-teetime?TeeOffTimeMin=0&TeeOffTimeMax=23',
    minAgeMinutes: 55, // bot-protected site: check at most hourly
    run: (browser) =>
      scrapeClubProphet(browser, { id: 'westminster', host: 'cityofwestminster.cps.golf', city: 'Westminster', defaultCourse: 'Golf Westminster' }, dates()),
  },
  {
    id: 'indiantree',
    name: 'Indian Tree (Apex)',
    bookUrl: 'https://indiantree.cps.golf/onlineresweb/search-teetime?TeeOffTimeMin=0&TeeOffTimeMax=23',
    minAgeMinutes: 55,
    run: (browser) =>
      scrapeClubProphet(browser, { id: 'indiantree', host: 'indiantree.cps.golf', city: 'Arvada', defaultCourse: 'Indian Tree' }, dates()),
  },
];

// Courses we can't read yet: shown on the dashboard as links.
const LINK_ONLY = [
  { id: 'westwoods', name: 'West Woods (Arvada)', bookUrl: 'https://www.westwoodsgolf.com/teetimes', note: 'Not checked yet: open the site' },
  { id: 'lakearbor', name: 'Lake Arbor (Arvada)', bookUrl: 'tel:+17208987360', note: 'May be closed: call (720) 898-7360' },
];

function dates() {
  return Array.from({ length: DAYS }, (_, i) => denverDate(i));
}

async function loadPrevious() {
  if (!process.env.PREVIOUS_URL) return null;
  try {
    const r = await fetch(process.env.PREVIOUS_URL, { signal: AbortSignal.timeout(15000) });
    return r.ok ? await r.json() : null;
  } catch {
    return null;
  }
}

const previous = await loadPrevious();
const prevStatus = (id) => previous?.sources?.find((s) => s.id === id);
const prevTimes = (id) => (previous?.times || []).filter((t) => t.source === id);
const today = denverDate(0);
const only = process.env.ONLY?.split(',');

const browser = await chromium.launch();
const sources = [];
let times = [];

for (const src of SOURCES) {
  if (only && !only.includes(src.id)) continue;
  const prev = prevStatus(src.id);
  const ageMin = prev?.lastSuccess ? (Date.now() - Date.parse(prev.lastSuccess)) / 60000 : Infinity;
  const status = { id: src.id, name: src.name, bookUrl: src.bookUrl };

  if (ageMin < src.minAgeMinutes) {
    Object.assign(status, { ok: true, lastSuccess: prev.lastSuccess, reused: true });
    times.push(...prevTimes(src.id));
  } else {
    const t0 = Date.now();
    try {
      const found = await src.run(browser);
      Object.assign(status, { ok: true, lastSuccess: new Date().toISOString() });
      times.push(...found);
      console.log(`${src.id}: ${found.length} open times in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
    } catch (e) {
      const msg = e.message.split('\n')[0];
      Object.assign(status, { ok: false, error: msg, lastSuccess: prev?.lastSuccess || null });
      times.push(...prevTimes(src.id)); // last good data, flagged by lastSuccess
      console.log(`${src.id}: FAILED — ${msg}`);
    }
  }
  sources.push(status);
}
await browser.close();

times = times
  .filter((t) => t.date >= today)
  .sort((a, b) => a.date.localeCompare(b.date) || a.mins - b.mins || a.course.localeCompare(b.course));

const out = {
  generatedAt: new Date().toISOString(),
  sources: [...sources, ...LINK_ONLY.map((l) => ({ ...l, linkOnly: true }))],
  times,
};
await mkdir('site/data', { recursive: true });
await writeFile('site/data/teetimes.json', JSON.stringify(out));
console.log(`wrote ${times.length} tee times from ${sources.filter((s) => s.ok).length}/${sources.length} sources`);
