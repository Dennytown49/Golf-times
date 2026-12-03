// Club Caddie public tee sheet (e.g. Applewood: apimanager-cc11.clubcaddie.com/webapi/view/<key>).
// One page load per date via the list view's own ?date=MM/DD/YYYY link; each tee-time card
// carries its details (players, time, price) in a hidden "slot" field on the booking form.
import { USER_AGENT, failIfBotCheck } from './common.js';

/** site: { id, host, key, course, city } */
export async function scrapeClubCaddie(browser, site, dates) {
  const context = await browser.newContext({ userAgent: USER_AGENT, timezoneId: 'America/Denver' });
  const page = await context.newPage();
  const times = [];
  const bookUrl = `https://${site.host}/webapi/view/${site.key}`;
  try {
    for (const date of dates) {
      const [y, m, d] = date.split('-');
      await page.goto(`${bookUrl}/slots?date=${encodeURIComponent(`${m}/${d}/${y}`)}&player=1&ratetype=any`, {
        waitUntil: 'domcontentloaded', timeout: 60000,
      });
      await failIfBotCheck(page);
      await page.waitForSelector('input[name=slot]', { state: 'attached', timeout: 15000 }).catch(() => {}); // none = no times
      const slots = await page.$$eval('input[name=slot]', (es) => es.map((e) => decodeURIComponent(e.value)));
      for (const raw of slots) {
        let s;
        try { s = JSON.parse(raw.replace(/\+/g, ' ')); } catch { continue; }
        const [h, mi] = s.StartTime.split(':').map(Number);
        const plan = s.PricingPlan?.[0] || {};
        const options = [
          [18, s.LowestPriceHoleRate_18 ?? s.HighestPriceHoleRate_18],
          [9, s.LowestPriceHoleRate_9 ?? s.HighestPriceHoleRate_9],
        ].filter(([, p]) => p != null);
        for (const [holes, price] of options) {
          times.push({
            date,
            course: site.course,
            city: site.city,
            mins: h * 60 + mi,
            minPlayers: s.MinimumPlayersAvailable ?? 1,
            spots: s.PlayersAvailable,
            holes,
            price,
            note: [s.HoleGroup === 'back' ? 'Starts on 10' : null, plan.IncludesCart ? 'Cart incl.' : null].filter(Boolean).join(' · ') || null,
            source: site.id,
            bookUrl,
          });
        }
      }
    }
  } finally {
    await context.close();
  }
  return times;
}
