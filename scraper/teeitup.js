// TeeItUp (GolfNow's course-direct booking engine): *.book.teeitup.com / *.book.teeitup.golf.
// Opens the course's public booking page like a visitor (one page load per course per date,
// using the page's own ?course=&date= links) and keeps the tee-time data that page loads.
import { USER_AGENT, failIfBotCheck } from './common.js';

const local = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Denver', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
function toLocal(iso) {
  const p = Object.fromEntries(local.formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, mins: Number(p.hour) * 60 + Number(p.minute) };
}

function toTimes(teetimes, facility, site, bookUrl) {
  const out = [];
  for (const tt of teetimes || []) {
    const { date, mins } = toLocal(tt.teetime);
    // A slot can have several rates (e.g. 9 and 18 holes, walking or riding). Keep the cheapest per hole count.
    const byHoles = new Map();
    for (const r of tt.rates || []) {
      if (r.isSimulator) continue;
      const fee = r.greenFeeWalking ?? r.greenFeeCart ?? null;
      const cur = byHoles.get(r.holes);
      if (!cur || (fee != null && (cur.fee == null || fee < cur.fee))) byHoles.set(r.holes, { ...r, fee });
    }
    for (const [holes, r] of byHoles) {
      const allowed = r.allowedPlayers?.length ? r.allowedPlayers : [tt.minPlayers, tt.maxPlayers];
      out.push({
        date,
        course: facility.name.replace(/\s+Golf (Course|Club)$/i, ''),
        city: site.city || facility.locality || '',
        mins,
        minPlayers: Math.min(...allowed),
        spots: Math.max(...allowed),
        holes: holes || null,
        price: r.fee != null ? r.fee / 100 : null,
        note: [tt.backNine ? 'Starts on 10' : null, r.greenFeeWalking == null && r.greenFeeCart != null ? 'Cart incl.' : null]
          .filter(Boolean).join(' · ') || null,
        source: site.id,
        bookUrl: `${bookUrl}?course=${facility.id}&date=${date}`,
      });
    }
  }
  return out;
}

/** site: { id, host, city?, facilityIds?: number[] (default: all courses on the site) } */
export async function scrapeTeeItUp(browser, site, dates) {
  const base = `https://${site.host}/`;
  const context = await browser.newContext({ userAgent: USER_AGENT, timezoneId: 'America/Denver' });
  const page = await context.newPage();
  const times = [];
  try {
    const facResp = page.waitForResponse((r) => /\/alias\/[^/]+\/facilities/.test(r.url()) && r.ok(), { timeout: 45000 });
    await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 60000 });
    facResp.catch(() => {}); // avoid an unhandled rejection if we bail out below
    await page.waitForTimeout(3000);
    await failIfBotCheck(page);
    let facilities = await (await facResp).json();
    facilities = facilities.filter((f) => !f.isSimulator && (!site.facilityIds || site.facilityIds.includes(f.id)));
    if (!facilities.length) throw new Error('No courses listed on booking page');

    let loaded = 0;
    for (const f of facilities) {
      for (const date of dates) {
        const resp = page.waitForResponse(
          (r) => r.url().includes('/v2/tee-times') && r.url().includes(`date=${date}`) && r.url().includes(`facilityIds=${f.id}`),
          { timeout: 30000 },
        );
        resp.catch(() => {});
        await page.goto(`${base}?course=${f.id}&date=${date}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
        await failIfBotCheck(page, 8000);
        let data;
        try {
          data = await (await resp).json();
        } catch {
          continue; // date not offered (outside booking window) or slow response
        }
        loaded++;
        for (const day of data || []) times.push(...toTimes(day.teetimes, f, site, base));
      }
    }
    if (!loaded) throw new Error('Booking page loaded but returned no tee-time data');
  } finally {
    await context.close();
  }
  return times;
}
