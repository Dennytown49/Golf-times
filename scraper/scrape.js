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
import { scrapeMemberSports } from './membersports.js';
import { scrapeClubProphet } from './clubprophet.js';

const DAYS = Number(process.env.DAYS || 7);

const SOURCES = [
  {
    id: 'denver',
    name: 'City of Denver Golf',
    bookUrl: 'https://app.membersports.com/tee-times/3660/4711/0',
    run: (browser) =>
      scrapeMemberSports(browser, { id: 'denver', url: 'https://app.membersports.com/tee-times/3660/4711/0', city: 'Denver' }, DAYS),
  },
  {
    id: 'lakewood',
    name: 'Lakewood (Fox Hollow, Homestead)',
    bookUrl: 'https://app.membersports.com/tee-times/3807/4902/0',
    run: (browser) =>
      scrapeMemberSports(browser, { id: 'lakewood', url: 'https://app.membersports.com/tee-times/3807/4902/0', city: 'Lakewood' }, DAYS),
  },
  {
    id: 'foothills',
    name: 'Foothills Park & Rec (Foothills, Meadows)',
    bookUrl: 'https://app.membersports.com/tee-times/3697/4758/0',
    run: (browser) =>
      scrapeMemberSports(
        browser,
        { id: 'foothills', url: 'https://app.membersports.com/tee-times/3697/4758/0', city: 'Denver (SW)', cityByCourse: { Meadows: 'Littleton' } },
        DAYS,
      ),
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

const CONCURRENCY = Number(process.env.CONCURRENCY || 4);
const PER_SOURCE_TIMEOUT_MS = 4 * 60000; // one slow site can't hold up the whole run

const browser = await chromium.launch();
let times = [];

async function runSource(src) {
  const prev = prevStatus(src.id);
  const ageMin = prev?.lastSuccess ? (Date.now() - Date.parse(prev.lastSuccess)) / 60000 : Infinity;
  const status = { id: src.id, name: src.name, bookUrl: src.bookUrl };

  if (ageMin < (src.minAgeMinutes || 0)) {
    times.push(...prevTimes(src.id));
    return Object.assign(status, { ok: true, lastSuccess: prev.lastSuccess, reused: true });
  }
  const t0 = Date.now();
  try {
    const found = await Promise.race([
      src.run(browser),
      new Promise((_, rej) => setTimeout(() => rej(new Error('Timed out')), PER_SOURCE_TIMEOUT_MS)),
    ]);
    times.push(...found);
    console.log(`${src.id}: ${found.length} open times in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
    return Object.assign(status, { ok: true, lastSuccess: new Date().toISOString() });
  } catch (e) {
    const msg = e.message.split('\n')[0];
    times.push(...prevTimes(src.id)); // last good data, flagged by lastSuccess
    console.log(`${src.id}: FAILED — ${msg}`);
    return Object.assign(status, { ok: false, error: msg, lastSuccess: prev?.lastSuccess || null });
  }
}

// Simple worker pool so several sites load at once.
const queue = SOURCES.filter((s) => !only || only.includes(s.id));
const sources = new Array(queue.length);
let next = 0;
await Promise.all(
  Array.from({ length: Math.min(CONCURRENCY, queue.length) }, async () => {
    while (next < queue.length) {
      const i = next++;
      sources[i] = await runSource(queue[i]);
    }
  }),
);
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
