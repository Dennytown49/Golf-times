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
import { scrapeTeeItUp } from './teeitup.js';
import { scrapeChronogolf } from './chronogolf.js';
import { scrapeQuick18 } from './quick18.js';
import { scrapeClubCaddie } from './clubcaddie.js';

const DAYS = Number(process.env.DAYS || 7);
const HOURLY = 55; // minutes; for sites with bot protection, so we don't hammer them

const memberSports = (id, name, path, city, extra = {}) => ({
  id, name, bookUrl: `https://app.membersports.com/tee-times/${path}/0`,
  run: (b) => scrapeMemberSports(b, { id, url: `https://app.membersports.com/tee-times/${path}/0`, city, ...extra }, DAYS),
});
const clubProphet = (id, name, host, city, defaultCourse) => {
  const url = `https://${host}/onlineresweb/search-teetime?TeeOffTimeMin=0&TeeOffTimeMax=23`;
  return { id, name, bookUrl: url, minAgeMinutes: HOURLY, run: (b) => scrapeClubProphet(b, { id, host, city, defaultCourse }, dates()) };
};
const teeItUp = (id, name, host, city, minAgeMinutes = 0) => ({
  id, name, bookUrl: `https://${host}/`, minAgeMinutes, run: (b) => scrapeTeeItUp(b, { id, host, city }, dates()),
});
const chronogolf = (id, name, slug, city) => ({
  id, name, bookUrl: `https://www.chronogolf.com/club/${slug}`, run: (b) => scrapeChronogolf(b, { id, slug, label: name, city }, dates()),
});

const SOURCES = [
  // MemberSports
  memberSports('denver', 'City of Denver Golf', '3660/4711', 'Denver'),
  memberSports('lakewood', 'Lakewood (Fox Hollow, Homestead)', '3807/4902', 'Lakewood'),
  memberSports('foothills', 'Foothills Park & Rec (Foothills, Meadows)', '3697/4758', 'Denver (SW)', { cityByCourse: { Meadows: 'Littleton' } }),
  // Club Prophet (Cloudflare-protected; checked at most hourly)
  clubProphet('westminster', 'Golf Westminster (Legacy Ridge, Walnut Creek)', 'cityofwestminster.cps.golf', 'Westminster', 'Golf Westminster'),
  clubProphet('indiantree', 'Indian Tree', 'indiantree.cps.golf', 'Arvada', 'Indian Tree'),
  clubProphet('westwoods', 'West Woods', 'westwoodsarvada.cps.golf', 'Arvada', 'West Woods'),
  clubProphet('gvr', 'Green Valley Ranch', 'greenvalleyranch.cps.golf', 'Denver', 'Green Valley Ranch'),
  clubProphet('fossiltrace', 'Fossil Trace', 'fossiltrace.cps.golf', 'Golden', 'Fossil Trace'),
  // TeeItUp (GolfNow's course-direct booking)
  teeItUp('riverdale', 'Riverdale (Dunes, Knolls)', 'riverdale.book.teeitup.golf', 'Brighton'),
  teeItUp('commonground', 'CommonGround', 'commonground-golf-course.book.teeitup.com', 'Aurora', HOURLY),
  teeItUp('murphycreek', 'Murphy Creek', 'murphy-creek-golf-course.book.teeitup.com', 'Aurora', HOURLY),
  teeItUp('brokentee', 'Broken Tee', 'broken-tee-golf-course.book.teeitup.com', 'Englewood', HOURLY),
  teeItUp('hylandhills', 'Hyland Hills', 'hyland-hills-blue-course.book.teeitup.com', 'Westminster', HOURLY),
  teeItUp('omni', 'Omni Interlocken', 'omni-interlocken-resort-golf-club.book.teeitup.com', 'Broomfield', HOURLY),
  teeItUp('toddcreek', 'Todd Creek', 'tcgc.book.teeitup.com', 'Thornton', HOURLY),
  // Chronogolf (South Suburban)
  chronogolf('littleton', 'Littleton Golf & Tennis', 'littleton-golf-tennis-club', 'Littleton'),
  chronogolf('lonetree', 'Lone Tree', 'lone-tree-golf-club-hotel', 'Lone Tree'),
  chronogolf('southsuburban', 'South Suburban', 'south-suburban-golf-club', 'Centennial'),
  chronogolf('familysports', 'Family Sports', 'family-sports-golf-course', 'Centennial'),
  // Quick18 / Club Caddie
  {
    id: 'thorncreek', name: 'Thorncreek', bookUrl: 'https://thorncreek.quick18.com/teetimes/searchmatrix',
    run: (b) => scrapeQuick18(b, { id: 'thorncreek', host: 'thorncreek.quick18.com', city: 'Thornton' }, dates()),
  },
  {
    id: 'applewood', name: 'Applewood', bookUrl: 'https://apimanager-cc11.clubcaddie.com/webapi/view/hbfdabab',
    run: (b) => scrapeClubCaddie(b, { id: 'applewood', host: 'apimanager-cc11.clubcaddie.com', key: 'hbfdabab', course: 'Applewood', city: 'Golden' }, dates()),
  },
];

// Public courses within ~25 miles of 80212 we can't read automatically yet: shown as links.
const LINK_ONLY = [
  { id: 'lakearbor', name: 'Lake Arbor (Arvada)', bookUrl: 'tel:+17208987360', note: 'Call (720) 898-7360' },
  { id: 'flatirons', name: 'Flatirons (Boulder)', bookUrl: 'https://www.chronogolf.com/club/flatirons-golf-course', note: 'No online times found' },
  { id: 'aurora', name: 'Aurora city courses (Aurora Hills, Saddle Rock, Meadow Hills, Springhill)', bookUrl: 'https://www.auroragov.org/', note: 'Search "golf" on the city site' },
  { id: 'heatherridge', name: 'Heather Ridge (Aurora)', bookUrl: 'https://www.golfclubatheatherridge.net/book-a-tee-time/', note: 'Open the site' },
  { id: 'raccooncreek', name: 'Raccoon Creek (Littleton)', bookUrl: 'https://www.raccooncreek.com/tee-times/', note: 'Open the site' },
  { id: 'arrowhead', name: 'Arrowhead (Littleton)', bookUrl: 'https://arcisgolf.com/clubs/arrowhead-golf-club/book-a-tee-time', note: 'Open the site' },
  { id: 'indianpeaks', name: 'Indian Peaks (Lafayette)', bookUrl: 'https://indianpeaksgolf.com/golf-tee-times/', note: 'Open the site' },
  { id: 'broadlands', name: 'The Broadlands (Broomfield)', bookUrl: 'https://www.thebroadlandsgc.com/tee-times', note: 'Open the site' },
  { id: 'duhighlands', name: 'DU Golf Club at Highlands Ranch', bookUrl: 'https://golf.teeitup.com/900904', note: 'Open the site' },
  { id: 'golfnow', name: 'GolfNow Hot Deals', bookUrl: 'https://www.golfnow.com/', note: 'Discounted resale times' },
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
