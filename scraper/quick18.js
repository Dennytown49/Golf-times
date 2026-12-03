// Quick18 public tee-time matrix (e.g. thorncreek.quick18.com). One page per date via ?teedate=YYYYMMDD.
// Each row: time, course, "2 to 4 players", then a price (or N/A) per rate column.
import { USER_AGENT, toMinutes, failIfBotCheck } from './common.js';

/** site: { id, host, city } */
export async function scrapeQuick18(browser, site, dates) {
  const context = await browser.newContext({ userAgent: USER_AGENT, timezoneId: 'America/Denver' });
  const page = await context.newPage();
  const times = [];
  try {
    for (const date of dates) {
      const url = `https://${site.host}/teetimes/searchmatrix?teedate=${date.replaceAll('-', '')}`;
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await failIfBotCheck(page);
      await page.waitForSelector('table.matrixTable', { timeout: 15000 }).catch(() => {}); // absent = no times that day
      const rows = await page.$$eval('table.matrixTable', (tables) => {
        const t = tables[0];
        if (!t) return null;
        const trs = [...t.querySelectorAll('tr')];
        const header = [...trs[0].querySelectorAll('th,td')].map((c) => c.innerText.trim());
        return { header, rows: trs.slice(1).map((tr) => [...tr.querySelectorAll('td')].map((c) => c.innerText.replace(/\s+/g, ' ').trim())) };
      });
      if (!rows) continue; // no tee sheet for this date
      for (const cells of rows.rows) {
        const mins = toMinutes(cells[0] || '');
        if (mins == null) continue;
        const players = /(\d+)\s*(?:to|or|-)\s*(\d+)|(\d+)\s*player/i.exec(cells[2] || '');
        // Cheapest price per hole count across walking/riding columns.
        const best = {};
        rows.header.forEach((h, i) => {
          const holes = /(\d+)\s*Holes/i.exec(h);
          const price = /\$(\d+(?:\.\d+)?)/.exec(cells[i] || '');
          if (!holes || !price) return;
          const n = Number(holes[1]);
          const v = Number(price[1]);
          if (!best[n] || v < best[n].v) best[n] = { v, riding: /riding/i.test(h) };
        });
        for (const [holes, b] of Object.entries(best)) {
          times.push({
            date,
            course: (cells[1] || site.host).replace(/\s+9 Holes.*$/i, ''),
            city: site.city,
            mins,
            minPlayers: players ? Number(players[1] ?? players[3]) : 1,
            spots: players ? Number(players[2] ?? players[3]) : null,
            holes: Number(holes),
            price: b.v,
            note: [b.riding ? 'Cart incl.' : 'Walking', /back 9/i.test(cells[1]) ? 'Back 9' : null].filter(Boolean).join(' · '),
            source: site.id,
            bookUrl: url,
          });
        }
      }
    }
  } finally {
    await context.close();
  }
  return times;
}
