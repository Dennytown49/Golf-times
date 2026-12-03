# Front Range Tee Times

One page showing open tee times across Denver-area public courses, refreshed
automatically by GitHub Actions and published with GitHub Pages.

**Dashboard:** https://dennytown49.github.io/Golf-times/

## What it checks

Public courses within about 25 miles of 80212.

| Booking system | Courses | How often |
|---|---|---|
| MemberSports | Denver (City Park, Wellshire, Kennedy, Overland Park, Willis Case, Harvard Gulch), Lakewood (Fox Hollow, Homestead), Foothills PRD (Foothills, Meadows) | Every run |
| TeeItUp | Riverdale Dunes & Knolls | Every run |
| TeeItUp (Cloudflare-protected) | CommonGround, Murphy Creek, Broken Tee, Hyland Hills, Omni Interlocken, Todd Creek | At most hourly |
| Club Prophet (Cloudflare-protected) | Legacy Ridge, Walnut Creek, Indian Tree, West Woods, Green Valley Ranch, Fossil Trace | At most hourly |
| Chronogolf | Littleton G&T, Lone Tree, South Suburban, Family Sports | Every run |
| Quick18 | Thorncreek | Every run |
| Club Caddie | Applewood | Every run |
| Link only | Lake Arbor, Flatirons, Aurora city courses, Heather Ridge, Raccoon Creek, Arrowhead, Indian Peaks, Broadlands, DU Highlands Ranch, GolfNow Hot Deals | — |

GolfNow itself isn't scraped: its terms of use forbid automated collection, and most courses
it lists are covered above through their own booking pages.

Each source is read by opening its public booking page in a headless browser,
the same way a visitor would. If a site's bot protection blocks the check, the
dashboard says so, links to the site, and shows that course's last good results
with their age. It never tries to get around a block.

Booking always happens on the course's own site; every row has a **Book** link.

## Schedule

`.github/workflows/update.yml` runs every 15 minutes from about 5 AM to 9 PM
Mountain time. GitHub sometimes starts scheduled runs late, so data can be
20–30 minutes old. To refresh right now: **Actions → Update tee times → Run workflow**.

GitHub pauses scheduled workflows in a repository with no activity for 60 days;
re-enable it from the Actions tab if that happens.

## Run it locally

```sh
npm ci
npx playwright install chromium
node scraper/scrape.js          # writes site/data/teetimes.json
ONLY=denver node scraper/scrape.js
npx serve site                  # or any static file server
```

## Adding a course

Add an entry to `SOURCES` in `scraper/scrape.js`. Another Club Prophet course
(`*.cps.golf`) only needs a new `scrapeClubProphet` entry with its host name.
