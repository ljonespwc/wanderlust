# Wanderlust

A private travel planner for two. Collect ideas and photos, react and save favourites,
plan days together, find restaurants, and ask Scout for suggestions you choose to keep.

## Stack

Next.js, React, TypeScript, SQLite, and Gemini. Google Maps, Places, and Routes are
optional integrations. Photos and account data are served through authenticated routes.

## Run locally

Use Node 22 and the checked-in lockfile.

```sh
npm ci
cp .env.example .env.local
```

Set a fresh `BETTER_AUTH_SECRET` and your private configuration in `.env.local`.
Use a dedicated `WANDERLUST_DATA_DIR`. Then:

```sh
npm run migrate
npm run provision
npm run build
npm start
```

The app listens on `127.0.0.1:3226`. In separate processes, run `npm run worker`
for Scout research and `npm run notifications` for push delivery. `npm run setup:push`
creates the private notification key. Account setup links are written under `access/`;
`npm run invite -- Lance` or `npm run invite -- Tina` renews a person's link.
Never share or commit these files. Signup is intentionally closed.

The existing live installation has its own configuration and process manager.
Do not run provision, migrations, or a second server against its data as a test.

## Links, bookings, and flights

Pasted public links offer a title, description, and publisher photo preview before
saving. Preview acceptance preserves handwritten notes; blocked sites still save
as ordinary links. The same public-URL protections and signed photo choices used
by Scout apply here. A preview never proves availability or booking status.

People can mark an idea already booked and add check-in/check-out dates. Booked
stays appear across their date range in Plan. Flight entry supports manual fields,
confirmation text, or date-specific Scout lookup using the existing Gemini setup.
Lookup searches published timetables as well as exact-date schedules. Timetable
times require a matching validity range and operating weekday; unverified times
stay blank while a sourced route can still be used. Conflicting routes are not
silently selected. Confirmation text is parsed without web search and its raw
text is not stored on the server. Every result is reviewed
before saving. Each flight has its own Scout lookup; accepting a result updates
that flight while preserving the others. Add another flight opens a fresh lookup,
and a pasted connection itinerary can fill multiple legs without replacing the
rest of the draft. Each leg becomes an idea, optionally scheduled on its local
departure date. Edit flight offers the same lookup and updates Plan when the
departure changes, with a concurrent-change check. Unscheduled flights remain
reachable in Plan. Booked stays offer Edit booking and View in Plan. No flight
subscription or live flight-status monitoring is involved.

## Plan

Plan uses one arrangement view. On desktop, drag a whole idea card or its six-dot
handle into a day, between days, or back to Your ideas. Days start collapsed and
open during a drag hover. A normal click opens details; day entries have compact
expandable previews. Used sidebar ideas show their day number and category.

The six-dot control also opens a day selector; touch and keyboard users keep this
click-based alternative. Remove from plan asks for confirmation everywhere and
keeps the saved idea. Deleting a day also keeps its ideas. Move Undo appears beside
the affected day; its completion message disappears after three seconds. Flights
and booked stays use booking dates instead of dragging. Print trip is retained.

`ArrangePlan.tsx` and `ArrangePlan.module.css` share the existing schedule action,
whose optional `placement` argument supports atomic insertion and a trip-revision
check. No new tables, provider calls, or dependencies are required.

## Photos and Google usage

Saved idea covers are private files on the app host, shared by Ideas, Plan, and
full details. Browsing them never calls Google Places or Gemini. Missing photos
use category artwork; Change photo offers Scout search or a personal upload.
Publisher previews and chosen Scout photos are saved locally with their source;
Google Places photos are never imported into permanent storage.

Saved places load Google ratings and hours only when Reviews & hours is opened;
review excerpts require another explicit click. Scout restaurant previews can
still request live Google data and photos. Maps and routes remain on demand.
Map pins request only coordinates, reused in a bounded in-memory cache for up to
24 hours. Opening the map never fetches ratings, reviews, hours, or photos.
The app records provider request attempts for diagnostics, without estimating a
bill or imposing a monthly allowance. Old estimate counters are retained only as
history. Google Cloud enforces the configured project-wide daily quotas; actual
costs and free allowances must be checked in Google Billing.

## Scout inspiration

Scout’s saved-idea checklists exclude flights, booked stays, and clear car-rental
or airport-transfer arrangements. Unbooked stays and experiences remain selectable,
including booked meals, tours, and activities. Saved selections are rechecked on
submission and retry. The excluded arrangements still supply background location
and timing context, without confirmation references. This does not change Ideas,
favourites, or Plan. Flights are also absent from the discovery category menu.
Saved results have one Open idea route, compact plan status, and recoverable Pass.
Accepted practical research lives inside Practical details with an optional
Refresh with Scout action. Research-source lists are hidden; original links and
required photo/provider credits remain.

## Verify changes

```sh
npm run typecheck
npm test
npm run build
```

Tests use disposable databases and do not call paid providers. For builds or manual
tests, explicitly select a temporary data directory. Check the affected browser flow
before applying a requested change to the live app.

Keep the regression tests in `tests/`. One-off import and fixture scripts have been
retired from the active app. Typechecking also rejects unused imports and parameters.
Before pushing, check `git ls-files --others --ignored --exclude-standard src tests
migrations public` for accidentally excluded application files. A release should
also build and pass tests from a clean source checkout.

## Git and recovery

This private repository contains application source, migrations, tests, generated
category artwork, branding, and fonts. It intentionally excludes real trips, photos,
accounts, credentials, setup links, backups, logs, historical research, and screenshots.
The source-only history starts on 2026-11-11; earlier local history is preserved on
the app host and is not published.

Before a change, inspect `git status` and preserve any existing work. Review the
diff, run the checks, commit the requested change, and push `main` to `origin`.
Push only the source branch; do not mirror local historical branches. Pushing source
does not deploy the app. Keep live deployment and database backup as separate steps.

`npm run backup` makes a consistent SQLite and referenced-photo backup in `backups/`.
GitHub protects the code, not live data or secrets. Keep private backups separately;
same-machine backups do not protect against disk loss. Local deployment instructions
and acceptance history remain in the excluded `docs/` and `ops/` directories.

## Restart the shared travel survey

From the configured app checkout, an operator can run:

```sh
npm run reset:travel-style -- --confirm
```

This first makes a verified private backup, then clears shared survey answers,
budgets and requirements and reopens the survey invitation for both accounts.
It preserves other settings, trips and their history. Existing open survey edits
become stale; reload the app before starting again. The database change is private
and is never committed to Git.
