// Club Prophet (*.cps.golf) public tee-time search — used by Golf Westminster and Indian Tree.
// Opens the public search page like a visitor, clicks each calendar day, and reads the cards.
// If the site's bot check doesn't let the page load, we report the source as unavailable
// rather than trying to get around it.
import { USER_AGENT, sleep, BlockedError, failIfBotCheck } from './common.js';

async function waitForSheet(page, isoDate, timeout = 60000) {
  // The search page is up once its calendar renders. A Cloudflare check page has no calendar.
  try {
    await page.waitForSelector('.day-unit', { timeout });
  } catch {
    const title = await page.title().catch(() => '');
    if (/just a moment|attention required|access denied/i.test(title)) {
      throw new BlockedError("The site's bot check didn't let the page load");
    }
    throw new Error('Booking page did not load');
  }
  // Then give the tee sheet up to 20 s to show cards for this date; none means no open times.
  await page
    .waitForFunction(
      (d) => [...document.querySelectorAll('time[datetime]')].some((t) => t.getAttribute('datetime').startsWith(d)),
      isoDate,
      { timeout: 20000 },
    )
    .catch(() => {});
  await sleep(1200); // let the rest of the list render
}

async function readCards(page) {
  return page.$$eval('mat-card', (cards) =>
    cards
      .map((c) => {
        const time = c.querySelector('time[datetime]');
        if (!time) return null;
        const txt = (sel) => c.querySelector(sel)?.textContent.replace(/\s+/g, ' ').trim() || '';
        return {
          datetime: time.getAttribute('datetime'),
          course: txt('.teetimecourseshort'),
          tee: txt('.tee-starting'),
          info: txt('.teetimeholes'),
          price: txt('.teetimetableprice'),
        };
      })
      .filter(Boolean),
  );
}

async function dismissPopups(page) {
  // Course notices open in a dialog with a "Close" button that blocks the calendar.
  for (let i = 0; i < 5; i++) {
    const btn = page.locator('mat-dialog-container button:has-text("Close"), .cdk-overlay-pane button:has-text("Close")').first();
    if (!(await btn.isVisible().catch(() => false))) return;
    await btn.click().catch(() => {});
    await sleep(400);
  }
}

async function clickDay(page, isoDate) {
  await dismissPopups(page);
  const day = String(Number(isoDate.slice(8, 10)));
  for (let attempt = 0; attempt < 2; attempt++) {
    const idx = await page.$$eval(
      '.day-unit',
      (units, day) =>
        units.findIndex((u) => {
          const btn = u.querySelector('button');
          const bg = u.querySelector('.day-background-upper')?.className || '';
          return u.textContent.trim() === day && btn && !btn.disabled && !/is-prev-month|is-disabled/.test(bg);
        }),
      day,
    );
    if (idx >= 0) {
      // Click the button itself so a leftover notice overlay can't swallow the click.
      await page.locator('.day-unit').nth(idx).locator('button').evaluate((b) => b.click());
      return true;
    }
    // Not in the visible month: try the calendar's "next month" arrow (button after the title).
    const next = page.locator('button.topbar-title ~ button').first();
    if (!(await next.count()) || (await next.isDisabled())) return false;
    await next.evaluate((b) => b.click());
    await sleep(800);
  }
  return false;
}

function parse(card, defaultCourse, city) {
  const [date, clock] = card.datetime.split('T');
  const [h, m] = clock.split(':').map(Number);
  const golfers = /(\d+)\s*-\s*(\d+)\s*GOLFERS?|(\d+)\s*GOLFERS?/i.exec(card.info);
  const holes = /(\d+)\s*HOLES/i.exec(card.info);
  const nineOr18 = /9 or 18/i.test(card.info);
  const price = /\$(\d+(?:\.\d+)?)/.exec(card.price);
  const tee = /(\d+)/.exec(card.tee);
  const course = (card.course || defaultCourse).replace(/^(.+?) - \1$/, '$1'); // "Legacy Ridge - Legacy Ridge"
  return {
    date,
    course,
    city,
    mins: h * 60 + m,
    minPlayers: golfers ? Number(golfers[1] ?? golfers[3]) : null,
    spots: golfers ? Number(golfers[2] ?? golfers[3]) : null,
    holes: nineOr18 ? 18 : holes ? Number(holes[1]) : null,
    price: price ? Number(price[1]) : null,
    note: [tee && tee[1] === '10' ? 'Starts on 10' : null, nineOr18 ? '9 or 18' : null].filter(Boolean).join(' · ') || null,
  };
}

/**
 * site: { id, host, city, defaultCourse }
 * dates: array of YYYY-MM-DD (Denver local)
 */
export async function scrapeClubProphet(browser, site, dates) {
  const url = `https://${site.host}/onlineresweb/search-teetime?TeeOffTimeMin=0&TeeOffTimeMax=23`;
  const context = await browser.newContext({ userAgent: USER_AGENT, viewport: { width: 1280, height: 900 }, timezoneId: 'America/Denver' });
  const page = await context.newPage();
  const times = [];
  const errors = [];
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await sleep(3000);
    await failIfBotCheck(page);
    await waitForSheet(page, dates[0]);
    for (const date of dates) {
      try {
        const showing = await page.$eval('time[datetime]', (t) => t.getAttribute('datetime').slice(0, 10)).catch(() => null);
        if (showing !== date) {
          if (!(await clickDay(page, date))) break; // past the booking window
          await waitForSheet(page, date, 30000);
        }
        for (const c of await readCards(page)) {
          const t = parse(c, site.defaultCourse, site.city);
          if (t.date === date) times.push({ ...t, source: site.id, bookUrl: url });
        }
      } catch (e) {
        if (e instanceof BlockedError) throw e;
        errors.push(`${date}: ${e.message.split('\n')[0]}`);
      }
    }
  } finally {
    await context.close();
  }
  if (!times.length && errors.length) throw new Error(errors[0]);
  return times;
}
