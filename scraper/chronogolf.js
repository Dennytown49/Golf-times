// Chronogolf / Lightspeed Golf club pages (www.chronogolf.com/club/<slug>).
// Opens the public tee-time list for each date (?date=YYYY-MM-DD&step=teetimes), presses
// "Show more tee times" until every result is loaded, and keeps the tee-time data the page itself fetches.
import { USER_AGENT, sleep, failIfBotCheck } from './common.js';

/** site: { id, slug, label, city } */
export async function scrapeChronogolf(browser, site, dates) {
  const context = await browser.newContext({ userAgent: USER_AGENT, timezoneId: 'America/Denver' });
  const page = await context.newPage();
  const times = [];
  const seen = new Set();
  let current = null;
  let loaded = 0;
  page.on('response', async (r) => {
    if (!r.url().includes('/marketplace/v2/teetimes') || !r.ok()) return;
    try {
      const data = await r.json();
      loaded++;
      for (const t of data.teetimes || []) {
        if (seen.has(t.id) || t.date !== current || t.frozen) continue;
        seen.add(t.id);
        const [h, m] = t.start_time.split(':').map(Number);
        const price = t.default_price || {};
        times.push({
          date: t.date,
          course: site.label + (t.course?.holes && t.course.holes < 18 ? ' (9-hole course)' : ''),
          city: site.city,
          mins: h * 60 + m,
          minPlayers: t.min_player_size ?? 1,
          spots: t.max_player_size ?? null,
          holes: t.course?.holes ?? price.bookable_holes ?? null,
          price: price.green_fee ?? price.subtotal ?? null,
          // The listed fee can be the 9-hole rate on an 18-hole course; say so.
          note: [
            t.hole === 10 ? 'Starts on 10' : null,
            price.bookable_holes && t.course?.holes && price.bookable_holes < t.course.holes ? `Price is ${price.bookable_holes}-hole rate` : null,
            t.has_deal ? 'Deal' : null,
          ].filter(Boolean).join(' · ') || null,
          source: site.id,
          bookUrl: `https://www.chronogolf.com/club/${site.slug}?date=${t.date}`,
        });
      }
    } catch {}
  });
  try {
    for (const date of dates) {
      current = date;
      await page.goto(`https://www.chronogolf.com/club/${site.slug}?date=${date}&step=teetimes`, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await failIfBotCheck(page);
      await page.waitForResponse((r) => r.url().includes('/marketplace/v2/teetimes'), { timeout: 30000 }).catch(() => {});
      // Results come 24 at a time ("Viewing 24 of 68"): press "Show more tee times" until all are loaded.
      for (let i = 0; i < 15; i++) {
        const more = page.getByRole('button', { name: /show more tee times/i }).first();
        if (!(await more.isVisible().catch(() => false))) break;
        const before = seen.size;
        const next = page.waitForResponse((r) => r.url().includes('/marketplace/v2/teetimes'), { timeout: 15000 }).catch(() => null);
        await more.click().catch(() => {});
        await next;
        await sleep(500);
        if (seen.size === before) break;
      }
    }
    if (!loaded) throw new Error('Booking page returned no tee-time data');
  } finally {
    await context.close();
  }
  return times;
}
