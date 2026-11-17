# Wanderlust

A private travel planner for individuals, couples, and friends. Collect ideas and photos, react and save favourites,
plan days together, find restaurants, and ask Scout for suggestions you choose to keep.

Cloudflare production is live at [wanderlust.day](https://wanderlust.day), with open signup through verified email links or codes. [CLOUDFLARE.md](CLOUDFLARE.md) is the current deployment, verification and recovery handoff. GitHub hosted builds watch `codex/cloudflare-production` for explicit production releases and `codex/cloudflare-migration` for staging. Hooli remains independent development, with no production hosting dependency.

## Stack

Next.js, React, TypeScript, and Gemini. Production uses Cloudflare Workers, D1,
private R2, Queues, Images and Email Sending. Local development retains SQLite
and filesystem media. Google Maps, Places, and Routes are optional integrations. Account data and private photos require authentication;
opt-in trip pages expose only the content selected by a trip owner.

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
npm run account:create -- you@example.com "Your name"
npm run build
npm start
```

The app listens on `127.0.0.1:3226`. In separate processes, run `npm run worker`
for Scout research and `npm run notifications` for push delivery. `npm run setup:push`
creates the private notification key. Account setup links are written under `access/`;
`npm run invite -- email@example.com` renews a person’s password setup link.
Never share or commit these files. Sign in with an email address; names are display names only.

The existing live installation has its own configuration and process manager.
Do not run migrations or a second server against its data as a test.

## Public entry routes

The public homepage lives at `/`. A valid signed-in session redirects an ordinary
root visit to `/app`; `/?home=1` deliberately opens the public page. Existing root
trip bookmarks forward to `/app` with their query state intact. `/sign-in` carries
a validated `next` destination through email-link and code verification.

`/app?new=trip` opens trip creation after sign-in and any required display name.
New accounts also get this first-trip entry when arriving through Sign in. Optional
trip details are collapsed; unfinished fields recover on refresh. Travel style is
an optional next step after the first trip. Invitations stay on `/join`, and public
read-only itineraries stay on `/trip/[token]`. Installed-app and notification
destinations use `/app`.

Privacy, Terms, Contact and photo credits are public routes. Contact uses the
existing Cloudflare email configuration to deliver to `hello@wanderlust.day`, with
validated reply addresses, same-origin checks, a honeypot and persistent IP/email
limits in the existing rate-limit table. No new database migration is required.

## Accounts and selected-trip sharing

New accounts start with no trips, survey answers, photos, or activity. Better Auth
handles email magic links and six-digit codes. New people verify their email before
an account is created, then choose a display name and start their first trip.
Existing accounts retain their IDs, trips, memberships, photos, and preferences.
Sessions last 30 days and renew with use. Links and codes expire in ten minutes;
links are one-use, codes allow five guesses, and send endpoints are rate-limited.

Loading a magic-link landing page does not sign in. Its confirmation button redeems
the token through a same-origin POST, so ordinary email-link scanners do not use it.
A code offers a way to finish in the original browser. Tokens/codes are hashed in
the database. First mailbox verification of a formerly unverified account retires
its old password and sessions through Better Auth; its identity and trips remain.

Email is off until an operator configures a verified Cloudflare sender. The REST
API works from the current Node host; moving hosting to Workers is not required.
Set `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_EMAIL_TOKEN` (Email Sending: Edit), and
`WANDERLUST_EMAIL_FROM` in private server configuration. Verify delivery before
enabling `WANDERLUST_EMAIL_ENABLED=true` and restarting for a full sign-in test.
With delivery off, existing email/password login and private setup links remain.

`WANDERLUST_PUBLIC_SIGNUP` defaults to false. With email enabled, existing accounts
and recipients of valid trip invitations can sign in. Enabling public signup also
allows new visitors to create their own empty account and makes the shared-trip
page's **Plan your own trip** link active. It never grants access to that trip's
editable data. Operator `account:create` remains available for private tests.

Open **Share trip → Invite someone to plan** to invite an email address. When email
is enabled, Wanderlust sends the invitation and also offers its copyable link. If
sending fails, the UI says so and keeps the link available. The recipient must
verify the invited mailbox before joining. With email disabled, the existing
private link/password flow remains available until cutover. Links work once for
seven days. Only owners can invite, revoke, or remove a member. Members can edit
that trip's content and preferences. Removing access keeps its ideas and notes.

Personal travel preferences seed new trips. Each trip then has its own editable
shared preferences, used by Scout for that trip. Sharing does not expose other
trips, personal defaults, or private activity. Original Lance/Tina trips and their
joint default profile remain intact; their new trips still start together.

Trip access is checked server-side, including direct idea/day/job IDs, private
photos, Places requests, Scout suggestions, and activity/push delivery. Every
trip-reading HTTP route must establish `withUser` before calling data helpers;
`appState` and `mutate` also establish their own user context. Only trusted operator
scripts and the queue worker run without request context. Migration 004 adds
memberships and one-use invitation hashes to the existing SQLite database. Existing
backup/restore includes all accounts, memberships, preferences, and private photos.

## Read-only trip pages

Trip owners can choose **Share trip → Share a trip page**. The editor previews the
same compact, date-led page recipients will see. Share the current plan, excluding any
days or activities, or choose **Only what I choose** for specific items. **Whole plan** mode
includes future additions; **Only what I choose** includes only selected ideas. Both
reflect later edits and moves when the same link is reopened or refreshed.

Days start collapsed, with calendar dates instead of day numbers. Opening a day
shows its stops. Full-plan pages also keep quiet/empty days. Included flights
appear near the top with departure/arrival information. Dates can be hidden.
Trip dates and flights are on for new shares; stays and activity photos are off. Existing choices are preserved. Photos appear as small
thumbnails inside the details when enabled. A short introduction and individual
share-page descriptions are optional. Personal notes, comments, booking references, prices, preferences,
research, and account details are never included. Descriptions stored in the
private idea-note field are deliberately not copied to public pages; optional
public descriptions are entered separately in Sharing choices.

Create the link only after reviewing the preview, then copy it to send yourself.
No recipient account is required. Owners can stop sharing or replace the link;
old links and their image URLs stop working. Archived trips also stop opening.
Migration 005 stores the link and visibility choices in the existing database.

Public pages use a separate allowlisted data projection and scoped photo route.
Only photos in the current shared projection can be retrieved with its opaque
token. Responses are dynamic, no-store, no-referrer, and marked not to index.
Public views use saved photos and never call Scout, Places, or Maps. Branding and
a brief value proposition introduce Wanderlust. The signup CTA follows the
public-signup setting and leads to verified email sign-in, never password setup.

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

Drag a day heading or its six-dot handle between days to change their order.
Click the handle for Move earlier/later; keyboard users can also use its arrow
keys. Reordering preserves dates, bookings, ideas, times, and notes. Conflicting
dates get a quiet warning, with Sort by date available only when needed. Sorting
keeps undated days in their slots and preserves the order of matching dates.
The nearby Undo restores the previous order unless the trip has changed since.
Adding a dated day or changing its date inserts it chronologically; new undated
days append. Editing only the title or removing a date retains the day's position.
Edit day contains the name and optional date, without a separate day-number field.

## Photos and Google usage

Saved idea covers are private files on the app host, shared by Ideas, Plan, and
full details. Browsing them never calls Google Places or Gemini. Missing photos
use category artwork; Change photo offers Scout search or a personal upload.
Publisher previews and chosen Scout photos are saved locally with their source;
Google Places photos are never imported into permanent storage.

Restaurants use the Places UI Kit Essentials detail panel for photos, ratings,
hours, and reviews. Saved ideas load it only when Photos, reviews & hours is
opened; Scout loads it when a restaurant's closer-look page is opened. Restaurant
result lists do not fetch raw Places details or photos. Closing and reopening
the disclosure retains the same component for that visit. There is no automatic
raw-API fallback or retry; an error offers Try again and Open in Google Maps.
Other saved places keep their existing on-demand Reviews & hours display.
Maps and routes remain on demand. Maps and panels share one weekly-channel Google
JavaScript SDK, loaded only when needed. Enable Places UI Kit on the project and
allow it alongside Maps JavaScript on the existing website-restricted browser key.
The server key and its Places/Routes restrictions are unchanged.
Map matching requests only identity and location fields; rich restaurant data is
requested by the detail display rather than during Scout matching too. Overlapping
reads for the same place share one in-flight request, with ordinary details and
reviews kept separate. Settled results are not retained between visits.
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

This first makes a verified private backup, then clears the original Lance/Tina
default survey answers, budgets, and requirements. It reopens their survey invitation.
It does not clear trip-specific preferences or any other account’s defaults.
It preserves other settings, trips and their history. Existing open survey edits
become stale; reload the app before starting again. The database change is private
and is never committed to Git.

The editable Shared by line starts with the owner name for new shares and appears beneath the recipient page title. Clearing it hides the line. Existing links do not gain names automatically.


## App billing and model

The live app uses `GEMINI_MODEL=gemini-3.5-flash-lite` and dedicated Google project
`wanderlust-lance-2026` (Wanderlust), under the existing billing account. Filter
Google Billing reports to this project for new Gemini, Maps, Places, and Routes
charges. Earlier shared-project costs remain in OpenClaw.

The ignored server environment holds separate restricted `GEMINI_API_KEY`,
`GOOGLE_MAPS_BROWSER_KEY`, and `GOOGLE_MAPS_SERVER_KEY` credentials. Server keys
allow Hooli's outbound IP; the browser key allows the live HTTPS origin and
localhost:3226. Never print or commit keys. No alerts or scheduled cost reports.
