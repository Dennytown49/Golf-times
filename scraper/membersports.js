// MemberSports public tee sheets (City of Denver, Lakewood, Foothills PRD, ...).
// Opens the public booking page like a visitor, steps forward one day at a time
// with the page's own "next day" arrow, and reads each tee-time card's label, e.g.
// "10:00 AM, City Park, 1 to 3 players, 18 holes only, walking only, $57.00".
import { toMinutes, sleep, USER_AGENT } from './common.js';


// Map MemberSports names to a course + start. Back-nine starts are still 18-hole rounds.
function parseLabel(label, city) {
  const parts = label.split(',').map((s) => s.trim());
  if (parts.length < 4) return null; // booked slot: label is just the time
  const mins = toMinutes(parts[0]);
  const rawName = parts[1];
  const players = /(\d) to (\d) players?|(\d) players?/.exec(label);
  const holes = /(\d+) holes/.exec(label);
  const price = /\$(\d+(?:\.\d+)?)/.exec(label);
  if (mins == null || !players || !price) return null;
  const minPlayers = Number(players[1] ?? players[3]);
  const maxPlayers = Number(players[2] ?? players[3]);
  const backNine = /back nine/i.test(label);
  const course = rawName.replace(/\s*Back Nine$/i, '').trim();
  return {
    course,
    city,
    mins,
    minPlayers,
    spots: maxPlayers,
    holes: holes ? Number(holes[1]) : null,
    price: Number(price[1]),
    note: [backNine ? 'Starts on 10' : null, /walking only/i.test(label) ? 'Walking' : null]
      .filter(Boolean).join(' · ') || null,
  };
}

async function readDay(page) {
  // Wait for the sheet to settle: cards present and stable.
  await page.waitForSelector('.teeTimeCard', { timeout: 30000 }).catch(() => {});
  let prev = -1;
  for (let i = 0; i < 10; i++) {
    const n = await page.locator('.teeTimeCard').count();
    if (n === prev) break;
    prev = n;
    await sleep(700);
  }
  const labels = await page.$$eval('.teeTimeCard', (els) => els.map((e) => e.getAttribute('aria-label') || ''));
  const header = await page.$eval('input.mat-datepicker-input', (e) => e.value).catch(() => null); // "12/3/2026"
  return { header, labels };
}

function headerToIso(h) {
  const m = /(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(h || '');
  return m ? `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}` : null;
}

/** site: { id, url, city, cityByCourse?: { [courseName]: city } } */
export async function scrapeMemberSports(browser, site, days) {
  const context = await browser.newContext({ userAgent: USER_AGENT, timezoneId: 'America/Denver' });
  const page = await context.newPage();
  const times = [];
  try {
    await page.goto(site.url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    for (let d = 0; d < days; d++) {
      if (d > 0) {
        const before = await page.$eval('input.mat-datepicker-input', (e) => e.value);
        // The arrow images sit right after the TODAY button: [prev, next].
        const next = page.locator('button.todayBtn ~ img, button.todayBtn ~ * img').last();
        if (await next.getAttribute('class').then((c) => /disabled/.test(c || '')).catch(() => true)) break;
        await next.click();
        await page.waitForFunction(
          (b) => document.querySelector('input.mat-datepicker-input')?.value !== b, before, { timeout: 20000 });
      }
      const { header, labels } = await readDay(page);
      const date = headerToIso(header);
      for (const l of labels) {
        const t = parseLabel(l, site.city);
        if (!t) continue;
        const city = Object.entries(site.cityByCourse || {}).find(([k]) => t.course.startsWith(k))?.[1];
        times.push({ date, ...t, city: city || t.city, source: site.id, bookUrl: site.url });
      }
    }
  } finally {
    await context.close();
  }
  return times;
}
