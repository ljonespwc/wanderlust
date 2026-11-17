# Cloudflare production — live

## Current checkpoint — November 17, 2026

Lodging searches now aim for four or five verified options from a wider pool.
Sources are assigned to individual properties, checked one per property before
alternatives, and cached within a 32-page request budget. If fewer than four
qualify, one replacement pass can add alternatives; the normal three model calls
can use at most two named-property recovery searches (seven total calls) when
broad search still leaves fewer than four verified options. All checks share
the same fetch budget. Citation-to-property mappings are retained. Grounded
search uses MEDIUM reasoning on the existing model; assignment/writing stay LOW. More-like-this searches exclude parent properties as well as
saved/dismissed stays. Final descriptions cannot silently shrink the verified
shortlist or change its names/URLs. Existing identity, private-URL, duplicate,
quote and availability safeguards remain. Mixed-category research, day planning,
comparisons and extraction retain their existing flow. No schema/dependency
changes. Live-model checks and staged browser checks must both return useful shortlists
for the exact Tokyo request and More-like-this. Verify both browser paths before
promoting the exact tested commit to production.

Scout lodging discovery now follows guide-based research with at most one
grounded property-page search before formatting results. Property sources are
prioritized within the existing 12-page fetch budget. Full property identity
still needs fetched evidence: known website decorations and a single structured
lodging entity are accepted, while wrong branches/units, hotel collections,
bot pages, duplicates and unsupported quote claims remain excluded. Other
explicit Scout categories, comparisons and detail extraction keep their existing
model flow. Failed follow-up searches retain the original source checks.
The empty-results screen gives one explanation, offers a guarded retry only when
no candidates exist, and avoids a misleading possibilities heading. The app
footer's About Wanderlust link is removed. No schema or dependency changes.
The exact Tokyo request returned two source-verified hotels in a three-call live
Gemini test; verify the exact hosted commit and result/retry UI before promotion.

Plan days now support touch hold-and-drag through the same full-card preview,
fixed-booking date cascade and complete Undo used on desktop. Swipes before the
hold keep scrolling; taps still expand days. Touch cancellation and unmount
clean up the drag, and touch handles have 44px targets. Flight lookup explicitly
asks for a flight number and date. Trains accept pasted confirmations as editable
Scout drafts; multiple journeys are offered individually, and only the chosen
journey is applied before the existing Save action. Confirmation import uses no
web search and does not persist pasted text or save a booking automatically.
No new dependency, schema migration, provider secret or production data change.
Typecheck, 465 tests, Node and Cloudflare builds passed locally. Chrome desktop
and touch-emulated tablet/phone checks covered dragging, exact Undo restoration,
scrolling, taps, cancellation, fixed bookings, flight controls and a real Gemini
train import/save/reload with synthetic data. Physical iPad Safari remains the
owner's device acceptance check after release. Verify the exact staged commit
before promoting that same commit to production.

Plan now uses the approved date-led photo rows: one existing featured stop,
compact category/travel icons, +N more stops, and separate edit/expand controls.
Manual day titles remain; empty days stay blank and undated days use Day N.
The sidebar, scheduling forms and idea-detail references use matching calendar
dates. Whole-card dragging, fixed-booking date cascades, optimistic saves and
complete Undo retain their existing mutation paths. Plan days slide open and
closed, and shared itineraries/owner previews use the same 340ms motion timing.
Shared featured photos and names are still selected only after privacy filtering.
No migration, dependency, paid lookup or saved-trip change is required.
Local typecheck, 458 tests, Node build and browser checks passed, including
responsive rows, day/stop dragging, exact Undo and animation reversals.
Verify the combined commit and Cloudflare build on staging before production.

The Share trip action now sits beside the trip title as a violet button, with
clean wrapping for longer titles. Shared itinerary and owner preview use compact
photo cards: a readable weekday/date, one featured stop with its existing photo,
+N more stops, and category circles. Manual day names remain. Empty days have no
expansion arrow; unavailable thumbnails disappear without a broken-image frame.
Summary photos, names, icons and counts are derived only from the filtered share
data. Flights and trains remain outside stop counts. The photo setting now reads
Show photos because it controls collapsed thumbnails as well as expanded details.
No migration, dependency, provider lookup or saved-trip change is required.
Typecheck, all 456 tests and both Node/Cloudflare builds passed, with desktop and
320/390px browser checks covering empty/busy days, missing photos and saved sharing
choices. Verify the exact staging commit before production promotion.

Plan, shared itineraries and owner previews now reuse the same compact category
circles and count logic. Flights and trains have their own indicators and never
add to the stop total; travel-only days omit the zero-stop label. Shared calendar
badges include weekdays. Recipient summaries are calculated after sharing filters,
so excluded items, hidden travel and hidden dates do not leak through the row.
Hover labels and screen-reader descriptions identify each category and quantity.
No migration, new dependency or saved-trip change. Typecheck, all 451 tests, Node
and Cloudflare builds passed; local Chrome verified filtered preview/recipient
parity, train-only days, keyboard expansion and desktop/narrow layouts. Verify
the exact commit on staging before promoting the same commit to production.

Shared-planning messaging now appears in the shared itinerary footer and owner
preview, the existing onboarding introduction, and an empty trip's Ideas board.
The footer shows partner, parents and friends examples; Start your own trip keeps
its `/app?new=trip` destination. The optional empty-trip invitation opens the
existing invite dialog directly, only for a solo owner without pending invitations,
and stays hidden during active onboarding. Scout remains the primary action.
No schema, dependency, sharing permission or saved-trip change is required.
Typecheck, all 445 tests, Node and Cloudflare builds passed. Local desktop/390px
checks verified the footer CTA, preview parity, travel-style entry, Scout entry,
and invitation/reminder behavior with intercepted local email. The owner reviewed
and approved all three screens. Verify the exact commit on staging before promotion.

The Plan Ideas sidebar is now 420px on large desktop screens. The existing
310px sidebar at 1200px and below, stacked layout below 1050px, typography,
photos, gap and all Plan behavior remain unchanged. This is a one-line CSS
change with no migration. Typecheck, 437 tests and the Node build passed;
local Chrome checks at 1396, 1280, 1164, 768 and 390 CSS pixels verified
expanded days/stops and no horizontal overflow. Verify the Cloudflare build
and staged layout before promoting the same commit to production.

Stop time/notes now survive removal from Plan, deletion of their day, and later
re-addition. The additive `0006_retain_stop_notes.sql` migration keeps the last
unscheduled time/note on its saved idea; placement writes transfer it atomically.
An explicitly cleared note stays blank. Drag previews, authoritative save results,
Undo and the scheduling form use the same retained value. No prior lost notes can
be reconstructed by this migration. Private retained notes are not included in
the shared itinerary projection. Typecheck, 437 tests and both production builds
pass; verify removal, reload, re-addition and Undo in staging before promotion.
The schema is backward-compatible, but rolling back the Worker restores the
original note-loss behavior on removal.

Plan drops and Undo now update immediately, with Saving in the affected day
until the server confirms. Successful moves return the authoritative Plan rows
without a second full-state read. Conflicts restore the saved arrangement;
uncertain network outcomes reconcile before reporting the result. Existing
membership, revision and fixed-booking protections remain. Celebration applies
only when adding an unused idea, not rearranging scheduled stops.

Ordinary days have no automatic title. Manual titles remain, and first/last days
can show Arrival day or Departure day from unambiguous saved flight facts.
The title model, worker loop, queue dispatch and cache reads are removed.
Migration `0005_retire_day_name_jobs.sql` retires naming triggers and pending
work; manual day titles, dates and placements are untouched. Historical naming
tables remain for compatibility. A rollback to the prior title generator would
also need its triggers restored; reverting Worker code alone does not restart it.
This release includes the already-deployed Scout location/photo fixes below.
Verify combined checks, the staging migration and browser flow before promotion.

Scout restaurant research gives the latest explicit location request precedence
over inherited areas, saved stops and prior results. It requests a venue page
first and promotes attributed sources matching the restaurant's full name.
Photos use at most two distinct matching sources; existing cached/manual photos,
credits and stale-write guards remain intact. Exact HTTPS Google grounding
redirects are allowed while each redirect target still passes the public-URL
and Google-photo restrictions. No migration, dependency or extra model stage.

Typecheck, 436 tests, Node and Cloudflare builds pass. Three live Gemini checks
(six model calls) verified day-card correction, Scout food correction and default
area behavior using synthetic context. The loader retrieved valid images from
all six screenshot restaurants' official pages. Grounding may still provide only
general pages for some suggestions; no uncited photo source is invented. Existing
empty-photo attempts retain their 24-hour expiry. Verify hosted checks and staging
before promoting this checkpoint. Real trip data was not changed for testing.

Shared trip pages and the owner preview now use one standard blue travel-doodle
wallpaper, with near-white disclosure headers, pale expanded panels, white detail
cards, and blue plane/violet bed icons. The preview is widened to show the same
wallpaper gutters. Existing trip content, photos, privacy projection, footer CTA
and disclosure behavior are preserved. The generated WebP is a 44KB static asset.
This is presentation-only: no migration, new dependency or saved-data change.
Local desktop/narrow-screen checks, typecheck, 430 tests and both Node and
Cloudflare builds pass. Verify exact-commit hosted checks and staging before
promoting this checkpoint to production.

Shared trip pages now show the cover on its own, with the black trip title
underneath. Dates, destination and attribution use the same black type in a
dot-separated row; narrow layouts move attribution to a clean second line.
The owner preview uses the same component. Optional introduction text remains
a per-trip sharing setting. This presentation change requires no migration.

The Plan day-row idea count excludes flights and trains, matching the Ideas
page's transport classification. Transport remains in the expanded itinerary;
a transport-only day shows 0 ideas. This display-only follow-up requires no
migration or stored-data change. TypeScript, all 430 tests and both builds pass.
Local browser verification shows 0 ideas on flight-only
days while expansion still reveals both saved flights. Verify hosted checks and
the exact staged commit before promoting this checkpoint.

Flight-day naming now receives trip position, connected journey endpoints,
local arrival-day context and evidence of a return to the starting airport.
The prompt favours arrival, setting off overnight, onward travel and departure
as appropriate, without flight numbers, layovers or invented activities in the
title. Single-flight days use the generator too; custom names remain untouched.
Only allowlisted booking facts reach the model. Flight caches refresh when
journey context changes, and shared titles cannot reuse hidden outward flights.

Migration `0004_journey_day_names.sql` updates existing derived-work triggers
and queues flight days for refresh; it adds no tables and changes no saved day
titles, dates, ideas or placements. Prior Workers remain schema-compatible for
rollback. All 430 tests, TypeScript, Node and Cloudflare builds passed locally.
The workerd/D1 test checks the real SDK request with an intercepted provider;
local checks do not establish live-model wording quality. Verify the exact
commit's hosted checks, staging, production migration and live names before
treating this checkpoint as deployed.

Shared trip pages now use the trip's existing cover as a panoramic header and
a violet signup footer. The owner preview uses the same presentation and the
same public-signup setting; its CTA opens the home page in a new tab. Flights
start collapsed, like stays. Populated days still expand; empty days stay plain.
No sharing scope, private-data projection, trip data, or schema is changed by
this presentation release. It is based on the Plan release `c90623d`, preserving
automatic day names and whole-bar dragging. Typecheck, all 423 tests, the Node
build, and the Cloudflare production build passed together. Exact-commit hosted
checks and deployment must pass before treating this checkpoint as live.

Automatic day names and whole-bar Plan dragging are ready for the approved
release. Empty unnamed days stay blank, one idea supplies its title without AI,
and multiple ideas get a short cached Gemini summary after a five-second
debounce. Custom names always win. Stale results and failed-input retries are
guarded, and shared pages never expose an excluded idea through an automatic
title. The additive `0003_day_names.sql` migration preserves existing titles,
dates, bookings and placements; a compatible prior Worker can still run against
the expanded schema if rollback is needed.

Planned ideas can be dragged from anywhere on their gray summary bar. Normal
clicks, timing controls, six-dot handles, booking restrictions and Undo remain.
The green day action now reads "Help plan this day". Local Chrome checks covered
within-day order, cross-day moves, expanded previews, Undo and reload. All 422
tests, TypeScript, Node and Cloudflare builds passed. Two bounded real-model
checks passed before that Plan release. The shared-page presentation work is
included in the checkpoint above. Verify the release through hosted staging and production
before treating the release as deployed.

Plan Undo notices now dismiss after 10 seconds for both stop moves and day
reorders. Previously the expiry effect skipped notices with Undo actions.
A newer notice gets a fresh timer; ordinary notices retain their 3-second expiry.
Typecheck, all 413 tests and the production build passed. Isolated browser checks
verified day-notice expiry, timer reset, and Undo restoring the order and dates.

Approved email identity update: both hosted environments configure sender
`Wanderlust <hello@wanderlust.day>` and Reply-To `hello@wanderlust.day`.
The shared mail helper uses the Cloudflare REST named-address object (`address`,
`name`) and `reply_to`, covering magic links, codes and invitations. Cloudflare
Email Routing forwards only the hello address to the owner's verified Gmail
destination; catch-all forwarding is disabled. Images and Hooli are unchanged.
Typecheck, all 413 tests and both builds passed locally. Final hosted deployment
and inbox evidence are recorded in the workspace email setup record. The
email-auth tests validate sender/reply headers on every exercised email flow.

Production notification delivery is enabled and verified. Lance approved the
release and Chrome opt-in, then requested a second test after missing the first.
Both provider deliveries completed on attempt 1; Lance confirmed seeing the second.
Commit f656aa0 passed GitHub run 43768933218 and deployed production version
48844fdb-53c2-4291-a180-4558c73a5f6c. Staging push stays off.

At Lance's request, all disposable migration acceptance data was removed from
production and staging: one production trip, two staging trips, both test-alias
accounts, dependent ideas/days/comments/reactions/jobs/invitations/share pages,
and all 12 associated R2 objects (including thumbnails). Both completed test-push
rows were removed; the real notification subscription remains enabled. D1 guards,
foreign-key checks and before/after non-test fingerprints passed. Each deleted R2
object was independently verified absent. Local synthetic databases, uploads,
fixtures, one-off probes and logs were removed (193 inventoried paths). Source,
automated regression tests, private migration backups and audit evidence remain.
The reloaded production homepage shows Lance's three original trips and no test trip.

After public launch, Lance requested a broader production regression pass. It
passed manual JPEG upload, private comments, dated Plan creation, removing a stop
while preserving its saved idea, re-adding it with a changed time, calendar-field
edits surviving reload, saved reactions and the Loved filter. A separate signed-out
browser verified the real shared itinerary, included photo/public caption,
excluded stop and private-note/comment omission, plus the working signup CTA.
Direct private media required sign-in. Revoking the test share disabled both its
page and photo URL while preserving the private trip and ideas. Before cleanup, independent D1
readback confirmed two ideas, two planned stops, November 17, one comment, one
Love and share enabled=0. No blocking defect or application-code change resulted.

This was desktop live-path regression, not exhaustive mobile/HEIF/flight/train/
booking/provider-failure testing. Device notifications passed the approved live test. The durable test matrix is in
[PRODUCTION-REGRESSION.md](PRODUCTION-REGRESSION.md). Screenshots are supporting
desktop-workspace evidence, never a runtime/build dependency.

Production is public at https://wanderlust.day. Lance explicitly approved public
launch on November 15, 2026. The temporary Worker-specific Access application
820ac2ab-357c-456f-bd75-aea79095e1f1 was removed through the dashboard. Fresh
cookie-free checks verified valid HTTPS, homepage HTTP 200, email auth enabled,
open signup enabled, null anonymous session, and private /api/data HTTP 401.
The signed-out browser renders the normal email sign-in form. Staging still
returns HTTP 302 to Cloudflare Access. Anyone may create a verified account;
private trips remain protected by app authentication and trip membership.

The approved two parked apex A records were replaced. GoDaddy remains registrar
and Cloudflare hosts DNS. The preserved www CNAME is not a verified custom domain
or redirect; share the exact https://wanderlust.day address.

Public launch was verified on documentation handoff commit 28a8fd7, GitHub run
43756869788 successful, hosted production build
359f761a-eb04-41fc-bca0-68d28ceef96c ready in 3m27s, version prefix 7606293b.
The application implementation is unchanged from the acceptance commit below.

GitHub commit 904a89b715e32dc62aa44194734054ae6f1a811a passed validation
43755210268 (typecheck, 413 tests, Node build and Cloudflare build). Production
hosted build f6220637-24a1-416f-9420-563e8225a858 deployed version prefix
1fa12426 in 2m34s. Prior 9f6fb5e also deployed through hosted build
37246f6d-9599-44de-a3d2-a96f03645ce9 in 3m40s. Hosted deployment preserved
both the dashboard-attached custom domain and encrypted secrets.

Normal release path: push codex/cloudflare-migration for protected staging;
explicitly promote a tested commit to codex/cloudflare-production for production.
Both have previews disabled and use the approved restricted Cloudflare-managed
build token. Build: npm run typecheck && npm test && npm run build:cloudflare
-- --env <environment>. Deploy: npx wrangler d1 migrations apply
wanderlust-<environment> --remote --env <environment> && npx wrangler deploy
--env <environment>. No build, runtime, data or credential depends on a Mac.
GitHub main still holds the Hooli development baseline; do not assume main pushes
deploy production until the release policy is explicitly changed.

Production has independent D1 ccd5bed6-4bcc-45d6-b240-929b317f007c, private
R2 wanderlust-production-uploads, production Scout/push queues and IMAGES.
Fresh completed source backup was transferred without signing keys; all 73 source
file hashes match. Independent D1 readback matched all 26 tables/245 rows,
rowids and sequences. All 71 R2 objects matched downloaded bytes/hashes.
Import recovery bookmark: 00000003-00000055-00005124-8a3cd94e620b345235f95e9c89c05bb8.
Hooli's checkout remains clean at ed93343, maintenance released and development
services, routes, data and credentials preserved. Its later development writes
are independent from production. Never overwrite either with the other blindly.

Eight production secrets are encrypted: BETTER_AUTH_SECRET,
CLOUDFLARE_EMAIL_TOKEN, GEMINI_API_KEY, GOOGLE_MAPS_SERVER_KEY,
GOOGLE_MAPS_BROWSER_KEY, WANDERLUST_PUSH_PRIVATE_KEY,
WANDERLUST_PUSH_PUBLIC_KEY and WANDERLUST_PUSH_SUBJECT. The production email
credential has only account Email Sending Edit. Google server credentials are the
approved Cloudflare-specific keys, separate from unchanged Hooli IP-restricted
keys. No credential value is in this repository. Email, signup and Scout are on;
production push is enabled after the approved opt-in and confirmed device test.
Staging push stays off. Existing Hooli-origin subscriptions were not imported.

Final-domain acceptance passed primary scanner-safe magic-link sign-in, reload
session persistence, all three original trip cards/covers and avatar. Production
sign-in and invitation emails reached Gmail Inbox with SPF, DKIM and DMARC passing.
The earlier staging invitation was Spam; do not conflate the two deliveries.
Lance approved one disposable Production launch test trip
b8a32359-6905-4a0e-abe4-3f78a335d876. Scout job
f2e95225-12b8-44fe-8fd5-054755e30d36 completed on attempt 1 without error;
Royal BC Museum was saved, automatically matched by Places, and rendered on Maps
at Victoria zoom 14. The recipient email-code login also passed. Before cleanup, its verified account had exactly one
membership, the invited test trip, independently checked in D1 and the browser.
No original trip was visible to that account.

Staging acceptance also passed invitation account verification, private-trip
isolation (including direct unauthorized navigation), signed-out read-only share
and active Plan your own trip signup entry, email-code login, photo upload and
Scout completion visible after closing/reopening the app. First manual map-pin
zoom was fixed and reproduced live. Google Places UI Kit rendered actual
restaurant photos/address/hours/phone. The quieter sign-in alternatives are
visually verified: Email me a sign-in code / Use a different email address.
HEIF/orientation remains unverified; Routes has no current UI caller.
Production push was subsequently confirmed as described above.

Hooli remains independent development; production writes now belong to Cloudflare.
Never restore a stale Hooli copy over live cloud data. For a code regression, roll
back the Worker to a known-good compatible version in Cloudflare Deployments;
database rollback is a separate reviewed recovery operation after preserving
current production data. Do not recreate test data or send further tests without
an appropriate task request.

All dated checkpoints below are historical. This current section overrides their
earlier pending/setup statements. Migration, public launch, the approved device
notification test, and disposable-test-data cleanup are complete.

## November 15 sender and data evidence

Email-code login and session persistence after reload also passed. The requested
login alternatives now read "Email me a sign-in code" and "Use a different email
address", with quieter stacked styling below the resend control.
Staging Scout is enabled for bounded provider acceptance after verifying that all
23 imported jobs were already ready (none queued/researching) and that no push
deliveries were pending. Push remains disabled. New acceptance work belongs in
the separate "Cloudflare acceptance test" trip; do not alter the copied real trips.

Lance approved open registration at production launch and the separate staging
test alias. Protected staging now enables public signup for recipient/account
acceptance; the Cloudflare Access perimeter still blocks unapproved visitors.
Magic-link delivery and sign-in passed with the existing account: all three trip
memberships retained, first verification retired the old password, and one new
session exists. Gmail verified SPF, domain DKIM and DMARC. Email-body previews
were disabled in Cloudflare; delivery metadata remains available.

A fresh completed Hooli backup was copied without notification signing keys;
all 73 files matched SHA-256. Staging D1's business tables were empty, schema
matched, and its pre-import state was exported privately. A guarded data-only
import preserved the installed schema/cloud ledger and replaced only the empty
baseline settings/application ledger plus one disposable test throttle row.
Independent D1 readback matched all 26 tables/245 rows, rowids and sequences.
Private R2 readback matched all 71 referenced objects (61 existing, 10 added).
The separate historical rehearsal database remains unbound and untouched.
This fresh copy is still acceptance data, not the final cutover snapshot.

Cloudflare Email Sending for `wanderlust.day` is enabled. SPF, DKIM and bounce
records are installed; the existing single DMARC record was accepted and retained.
The approved test reached Lance's Gmail inbox (also confirmed by Lance). SPF and
DMARC passed; the first message preceded DKIM propagation, so a subsequent real
auth message must verify the domain signature. Google's public DNS now resolves it.

Staging has encrypted `BETTER_AUTH_SECRET`, `CLOUDFLARE_EMAIL_TOKEN`,
`GEMINI_API_KEY`, `GOOGLE_MAPS_SERVER_KEY` and `GOOGLE_MAPS_BROWSER_KEY`.
The email token grants only account Email Sending Edit. Its value never entered
files or Git. Google server keys are separate from Hooli's IP-restricted keys.
The existing browser key now allows the exact staging and wanderlust.day origins
in addition to the existing development origins; its two API restrictions remain.

Sender/account settings are nonsecret and committed to Git. Staging email, signup
and Scout are enabled; push is disabled. Hooli source and services remain intact.
The remainder of this file records setup history and operating procedures.

This branch starts from `ed933437f1081c12c7f38c49f7991d50f581db2b`.
It is preparation for migrating production off Hooli; it is **not deployable
production software yet**. Hooli's development checkout and running services
have not been changed. Do not merge or point the real domain here until the
remaining live-provider, hosted-staging and cutover checks pass.

## Build and local preview

Use Node 22 (`nvm use`), then `npm ci` and `npm run build:cloudflare`.
OpenNext 1.20.17 preserves Next.js 16.4.5 and the current application routes.
Wrangler 4.162.0 runs the generated Worker with `npm run preview:cloudflare`.
The default configuration is a local migration check: D1, Images and a
placeholder R2 bucket are emulated by Wrangler. The explicit `staging`
environment binds only its isolated resources below. The production environment
is separately gated with no public route. Staging queue/cron handlers are deployed;
Scout is enabled and push remains disabled.

OpenNext's production build passed on November 14, 2026. In local workerd,
the homepage, health route, and email-configuration route return HTTP 200.
The bundle selects Cloudflare Images/R2, public fetch and D1 authentication.
Scout and notifications now use D1 leases, separate queue consumers and scheduled
recovery. Their live-provider and real-data acceptance checks remain outstanding. The converted
routes below do not establish whole-application acceptance.
A successful bundle does not establish application compatibility.

The normal Node build retains Sharp and local files. Cloudflare's build uses
explicit module replacement before Next's TypeScript path resolution. This is
limited to image processing, uploads, public fetching, auth storage, the
shared async SQL adapter, authenticated trip reader, notification key loading, background dispatch, and Worker-compatible
Google SDK/HTML parser entry points. All image consumers,
including pasted-link previews and Scout image inputs, use those adapters.
Private media routes retain authorization and no-store headers; trip access
and avatar visibility are checked again after asynchronous object reads.
Paired upload failures clean up completed writes without saving media records.

Build/test outside iCloud-managed Documents when files are offloaded. The
verified temporary checkout for this run was
`/private/tmp/wanderlust-cloudflare-build-20261114`; it contains no live data.
The durable source is this Git branch, not that disposable directory.

`.github/workflows/cloudflare-checks.yml` runs on GitHub-hosted Linux for
migration-branch pushes and pull requests. Lance completed GitHub CLI workflow
authorization on November 14. The workflow has read-only repository permission,
no cloud credentials, and no deploy step. Verify its hosted result for each
commit; a passing build does not establish staging acceptance.

The first hosted run passed at `e67da45`:
[GitHub checks](https://github.com/ljonespwc/wanderlust/actions/runs/43672017134).
Later commits must pass their own hosted run.

### Hosted staging deployment

On November 15, `wanderlust-staging` was bootstrapped from GitHub checkpoint
`fe69428` with public URLs disabled, then connected to the private GitHub
repository. The GitHub app installation is limited to `ljonespwc/wanderlust`.
Cloudflare Workers Builds watches `codex/cloudflare-migration`; other-branch
preview builds are disabled. The dashboard calls that trigger its production
branch, but it deploys only this isolated staging Worker, not Wanderlust production.

The saved hosted build command is:

```sh
npm run typecheck && npm test && npm run build:cloudflare -- --env staging
```

The saved hosted deploy command is:

```sh
npx wrangler d1 migrations apply wanderlust-staging --remote --env staging && npx wrangler deploy --env staging
```

Node is pinned by `.nvmrc`. The separate GitHub Actions workflow also checks the
normal Node build. Cloudflare runs builds, migrations and deployment in hosted
infrastructure; no Mac, local path, tunnel or local CLI credential is required.
Verify the exact commit and deployment result in Workers Builds before treating
a push as released. The first hosted redeployment succeeded for `2f18cff` in
2m46s: build `849c9985-f0e7-4296-b57c-eb556dc78fc1`, deployed version
`db7451c9-3c44-4caa-ac7a-5b0a8aa35fbb`. Independent GitHub checks also passed:
[run 43740100451](https://github.com/ljonespwc/wanderlust/actions/runs/43740100451).
The initial manual staging version was
`22f1002a-ec44-4d51-924f-3e0f7384ff10`.

The Cloudflare-managed build token was reduced to the explicitly approved
account-scoped Workers Scripts/D1/Queues Edit and R2 Storage/Account Settings Read
permissions before builds were enabled. No zone, email, AI, container, user-profile
or unrelated product permissions remain. Its value stays in Cloudflare. A separate
custom token created during setup is unused and has no saved value; record its
cleanup separately rather than confusing it with the managed build credential.

### Protected staging origin

Lance activated Zero Trust Free on November 15. The staging Worker now has a
Worker-level Access policy covering **all traffic**, including all domains and
previews, allowing only existing Cloudflare account members. This policy is
attached to `wanderlust-staging`, not every Worker in the account. The Access app
ID is `a492a452-eddd-4360-9cee-52b7d87a2b95`; its team domain is
`flat-bird-4299.cloudflareaccess.com`. Do not remove this policy while staging
has a reachable URL or private test data.

The staging configuration enables
`https://wanderlust-staging.lancecj-github.workers.dev` only after that policy was
saved and verified. It sets Better Auth's URL/trusted origin to the same address.
A separate random `BETTER_AUTH_SECRET` was piped directly into the staging
Worker secret store; no value was saved in source, files or chat. Wrangler's
secret listing confirms its presence and all four provider/email secrets above.
Anonymous requests redirect to Access; an authorized browser reaches the app.
Public signup inside staging does not remove this perimeter.

## Isolated staging resources

Workers Paid is active in account `d797a92605515e2f17988d4ce8ced066`.
CLI OAuth was approved by Lance; Wrangler stores its credential encrypted with
the key in macOS Keychain. Never copy that credential into source or CI logs.

- D1: `wanderlust-staging`, ID `81dc29fe-60c7-48c7-a549-14742d908537`.
  Applied `0001_application_baseline.sql` and `0002_atomic_write_guards.sql` through Wrangler. Remote verification:
  the fresh acceptance import matched all 26 source tables/245 rows before test
  writes. Later test accounts, trips and provider jobs belong only to staging.
- R2: `wanderlust-staging-uploads`. All 71 fresh-source objects were independently
  verified before acceptance uploads. `r2.dev` access is disabled and there are no
  custom domains; authorized app media routes serve private objects. Haunted
  Garage remains untouched.
- Isolated historical-data rehearsal D1: `wanderlust-rehearsal-20261115`, ID
  `a8432c54-eb7c-482b-8e44-3c5782ce196b`. Verified 26 application tables and
  227 rows; cloud migrations 0001/0002 adopted after full verification. This
  database has no deployed Worker binding and is not the final production copy.
- Queues: `wanderlust-staging-scout` and `wanderlust-staging-push`, created
  November 15. Scout ran two bounded provider acceptance jobs; push remains off.
- Worker: `wanderlust-staging`. The workers.dev origin is behind the all-traffic
  Access policy above; preview URLs remain disabled.
  It binds the staging acceptance D1 and private staging R2, never the historical
  rehearsal or production database. Its separate auth and approved provider
  secrets are configured. No production routes are bound.

For a new empty D1 target, use the environment and database name explicitly:

```sh
npx wrangler d1 migrations apply wanderlust-migration-local --local
npx wrangler d1 migrations apply wanderlust-staging --env staging --remote
```

`migrations/cloudflare/` is the cloud migration history; the top-level SQLite
rebuild migrations are for Node only. The frozen baseline includes Better Auth
and the final schema from application migrations 001–008. Epoch timestamps in
its legacy ledger mean a fresh baseline, not a historical data migration.
Add new numbered cloud migrations; do not rewrite applied files. Tests compare
the resulting schema/defaults against a fresh Node schema and exercise D1
constraints. `scripts/d1-schema.ts` creates the baseline only when absent.

An existing exported database must **not** have the empty baseline replayed
over it. Follow the verified import/adoption procedure below, which verifies
schema and records the cloud baseline in `d1_migrations` after import.
Do not delete/recreate an existing target just to make an import succeed.

## Verified migration prerequisites

- Existing application: 345 baseline tests and TypeScript passed.
- Current data-rehearsal checkpoint: **413/413 tests**, TypeScript and both
  production builds passed locally. The compiled loopback Worker serves home,
  health and email configuration; unauthenticated data returns 401 and D1-backed
  sign-in rejects a nonexistent fixture account with 401. A separate compiled
  Worker run with three synthetic local D1 accounts verified creating an invite,
  rejecting the wrong account, accepting only once, denying editor invitations,
  and removing access. The latest compiled Worker also returns authenticated
  home/selected-trip data with 200, preserves no-store headers, and returns 404
  for removed and unrelated accounts. Background processing remains below. The
  loopback preview was stopped after verification.
- Previous checkpoint: **352/352 tests**, TypeScript, normal Node production build,
  and OpenNext Worker production build passed. Local R2 tests cover byte
  integrity, private metadata, overwrite prevention, traversal rejection, and
  deletion. Local Images tests cover metadata extraction, WebP output, EXIF
  removal, and invalid/oversized input. Real-service crop, orientation, visual
  fidelity, and HEIF support remain staging acceptance checks.
- Offline exporter tests cover SQL values (including NULs and Unicode), rowid
  order, foreign keys, AUTOINCREMENT high-water marks, photos/avatars, private
  file permissions, source preservation, refusal to overwrite, missing media,
  and D1's 100 KB statement limit.
- A disposable workerd D1 check imported all 26 tables, the Better Auth schema,
  and all eight application migrations without foreign-key errors.
- The actual application's Better Auth options, signup/invitation hook,
  confirmation route and sender now run in workerd/D1 tests. Outbound mail is
  intercepted: no real emails. Checks cover legacy account ID/trip preservation,
  retirement of its unverified password, secure 30-day cookies, separate new
  accounts, revoked/expired/accepted/non-owner invitations, signup/mail gates,
  delivery failure, expiry, wrong-code attempt limits, replay and simultaneous
  confirmations. Invitation acceptance is covered separately below; actual
  inbox delivery remains outstanding.
- Invitation info/creation/revocation, selected-trip acceptance, member removal
  and sharing state now use one async implementation for Node and D1. Permission,
  maintenance, current invitation, account and membership guards are checked
  inside the same transaction as dependent writes. D1 uses a CHECK constraint
  in a short-lived guard row so a failed condition rolls back the entire batch.
  Tests cover concurrent accepts, cleanup of activity/cancellation of jobs on
  removal, stale versions, revoked permissions, late SQL errors and empty guard
  rows after both success and failure. The legacy recovery path remains intact.
- Authenticated trip state now uses the same SQL and state assembly on Node and
  D1, read in one consistent database snapshot. Every selected-trip content query
  includes membership; unauthorized queries return no content before assembly.
  A rich synthetic database round-trip compares Node/D1 home and trip state,
  ordering, Passed filtering, selected and Scout photos, household/personal/trip
  preferences, activity pagination, private defaults and revocation. Existing
  synchronous Node mutation callers retain their API. Cloudflare's complete
  data GET/POST routes do not load the native database or legacy store.
- Cloudflare auth throttling uses `CF-Connecting-IP`, retaining the existing
  Node header behavior. A runtime test varies forged `X-Forwarded-For` values
  and still reaches the same limit. Preserve the edge-supplied header; see
  [Cloudflare's header semantics](https://developers.cloudflare.com/fundamentals/reference/http-headers/#cf-connecting-ip).
- View-only trip pages, owner settings and public photo authorization now use
  shared asynchronous Node/D1 code. Snapshot queries are scoped to the owner or
  a live token; output retains the existing public field allowlist. Version,
  ownership, maintenance and trip revision checks commit atomically with edits.
  Actual D1/R2 tests cover concurrent saves, token replacement, hidden photos,
  disabled pages and revocation during an in-flight object read. The compiled
  loopback Worker renders the public page, excludes private notes, preserves
  no-store/no-referrer/noindex and returns 404 after the link is disabled.
- Private media and avatar reads now authorize through D1 before and after R2
  reads. Avatar changes capture the previous reference in the same guarded
  transaction as the update, then remove superseded objects. Actual D1/R2 tests
  cover membership/household visibility, revocation during reads, concurrent
  replacements, database failure cleanup and maintenance. Image processing in
  that test uses a deterministic double; provider fidelity remains unverified.
  The legacy recovery route also uses atomic one-use/expiry guards, password
  replacement and session/subscription revocation. Magic links/codes remain
  the consumer login experience.
- Notification preferences, guide progress, activity read/dismiss actions and
  paginated activity reads now run on D1. Node's synchronous mutation callers
  and the asynchronous HTTP path share the same SQL plans. JSON field merges
  happen inside the transaction, so concurrent guide updates or card dismissals
  preserve each other. Tests cover personal isolation, current membership,
  maintenance, pagination, read cutoffs, quoted keys and contribution flags.
  The compiled Worker also passes actual data-POST and activity-route probes.
- Travel-style saves use the same validated SQL plan on Node and D1, retaining
  personal/legacy-household/trip scopes, unchanged-save behavior, version checks
  and guide/activity updates in one transaction. Actual D1 tests verify stale
  concurrent saves, membership, maintenance and rollback after activity failure.
  Activity coalescing itself now uses transactional SQL: current recipients,
  merged edit/photo events, unread reset, reaction Undo, push/age boundaries and
  monotonic timestamps are tested in D1. Its internal Undo marker is deleted in
  the same transaction and never remains in committed activity. The compiled
  Worker passes save/stale-version/unrelated-account travel-style probes.
- Trip creation now uses one SQL plan on Node and D1, atomically saving the
  trip, current household ownership, seeded travel preferences and activity.
  An invited collaborator's new trip has only that person's ownership, unless
  they already belong to the existing explicit household group. D1 tests prove
  independent access, household compatibility, preference seeding, maintenance
  and rollback after activity failure. Actual compiled HTTP creation returns
  the creator's trip and sharing rights while unrelated accounts receive 404.
- Trip editing also uses one guarded SQL plan. A stale revision, removed member,
  maintenance or later SQL failure rolls back the edit and activity together.
  Identical field saves keep the existing revision-increment behavior without
  inventing activity. Node/D1 tests cover these cases, and the compiled Worker
  passes edit/persist/stale-version/unrelated-account probes.
- Idea creation now uses shared validation/SQL plans and existing creation
  receipts. Simultaneous retries return the same saved idea with one revision
  increment, guide update and activity event. Only a proven rolled-back receipt
  conflict is handled as a replay; unknown write failures are not retried.
  D1 tests cover normalized amounts, replay without overwriting, permission and
  maintenance checks, and late-failure rollback including the receipt. The
  compiled Worker passes concurrent HTTP saves and persistence checks. Node
  composite flight/train operations retain their enclosing activity transaction.
  Existing content-to-activity rules are shared with the D1 plans.
- Reactions, shared priorities and comments now share Node/D1 SQL plans.
  Consistent snapshots and transaction guards protect the contribution and its
  guide/activity effects. Concurrent changes without a client revision rebase
  only after a proven guard rollback, with at most three attempts. D1 tests
  preserve both users' contributions, shared priority/Passed semantics, reaction
  Undo, comments, revocation and late-failure rollback. Compiled HTTP checks
  confirm persistence and revision increments for all three actions.
- Calendar creation/editing, date cascading and Undo, deletion and scheduling
  now share Node/D1 plans. Competing initial day creation and retry receipts
  avoid duplicates. Booked travel anchors and calendar slots stay intact;
  deleting a day or unscheduling preserves ideas, bookings and contributions.
  Flight/train entries and idea edits compose these same rules in one guarded
  transaction, including new days, placements, revision and activity effects.
  Manual map pins retain optimistic versions and are cleared only by the
  existing identity-change rules. D1 tests cover concurrent submissions, stale
  placements, revoked membership, maintenance and late-failure rollback. The
  compiled Worker passes actual HTTP calendar setup, train replay, manual pin,
  idea edit, cascade/Undo, day deletion, flight save/edit and stale-edit checks.
- Maps usage counters, place references, day routing and automatic pin saves
  now use D1. Permission checks run in scoped reads and after provider I/O;
  version/Passed guards prevent stale automatic matches from replacing manual
  corrections or edits. Only confirmed rollback permits a bounded rebase.
  Coordinate caching is bounded and opportunistic; it needs no persistent
  process or post-request timer. Photo-search context and AI image metadata
  reads also use D1, while flight and link-preview routes no longer import the
  native mutation store. Real workerd tests cover map concurrency, late manual
  correction, revocation, routes, maintenance, attribution and private context.
- The Cloudflare build selects `@google/genai/web` server-side, preserving the
  installed SDK and API calls without its Node subprocess-auth dependencies.
  It also selects Cheerio's browser entry, retaining its HTML parser without
  Node-only stream/URL loaders. See [Google's web client source](https://github.com/googleapis/js-genai/blob/main/src/web/web_client.ts).
  The actual flight route and SDK complete a workerd test with an intercepted
  Gemini response; no real API key or paid call is used. Compiled Worker probes
  verify D1 map paths and the photo/flight credential gates. Live production
  credential compatibility, quotas and provider responses remain unverified.
- Trip photos and source previews now use shared asynchronous D1/R2 writes.
  Media records, cover references, candidate attachments, revisions and activity
  commit together with current permission/maintenance guards. Scout-photo
  attempts use the existing persisted attempt fields as a guarded lease;
  obsolete downloads cannot replace newer attempts, changed subjects or manual
  choices. Known failures remove newly uploaded objects. An uncertain D1
  response preserves them because the transaction may already have committed;
  the same protection now applies to avatars. Tests simulate a successful
  commit followed by a lost response and verify the saved object still exists.
  Full regression and workerd tests cover revocation during upload, late SQL
  rollback, manual-choice preservation and lease expiry. The compiled Worker
  uploads a synthetic PNG through its real route, converts it with local Images,
  reads the WebP from private R2, persists the selected cover and denies another
  account. Real-provider image fidelity remains a staging check.
- Scout request creation, cancellation/retry, dismissal, candidate acceptance,
  draft edits and day application now share guarded Node/D1 plans. Request
  context is a consistent, membership-scoped snapshot. Concurrent duplicate
  requests converge; individual captures remain private to their initiator.
  Acceptance, optional scheduling/reactions, photo attachment, revisions and
  activity commit together. Draft versions, existing bookings, Passed items,
  manual edits and reviewed proposal conflicts retain their prior behavior.
  Guard failures may rebase only after proven rollback; unknown outcomes are
  never automatically retried. Workerd tests cover simultaneous requests,
  draft/apply replay and late-failure rollback. The compiled HTTP Worker also
  verifies these paths with synthetic data and no AI-provider calls. Actual
  research execution is covered by the event-driven consumer below.
- Notification subscriptions, device status, test-delivery queuing and sign-out
  cleanup now use D1. Subscription transfer removes the previous account or
  session's queued deliveries atomically, same-session renewal preserves the
  historical-activity cutoff, and concurrent test requests admit one delivery.
  Session validity and maintenance are checked in the write transaction; guide
  progress commits with subscription creation. Workerd tests cover late session
  revocation and rollback. Compiled HTTP checks cover ownership and sign-out.
  Cloudflare reads `WANDERLUST_PUSH_PUBLIC_KEY`, `WANDERLUST_PUSH_PRIVATE_KEY` and
  `WANDERLUST_PUSH_SUBJECT` from Worker secrets; Node retains its existing private
  key file. No real signing key was transferred, and no notification was sent.
  Browser notification opt-in is specific to the origin; the migration must
  account for re-enabling it on `wanderlust.day`.
- Scout execution now runs in queue events, independent of the HTTP request or
  a Mac process. D1 conditional claims prevent duplicate paid runs; exact attempt
  leases prevent cancelled/older work from overwriting a retry. Results and
  activity commit atomically. A scheduled dispatcher recovers missed queue sends;
  expired research fails once for deliberate user retry. Runtime tests exercise
  the actual Google SDK against intercepted responses, duplicate delivery,
  cancellation, late failures and lost committed responses. The compiled custom
  Worker verifies scheduled recovery with local synthetic D1 data and no provider
  credential. `WANDERLUST_JOBS_ENABLED=false` keeps background work inert by default.
  Isolated staging queues exist; real-provider verification remains outstanding.
- Notification grouping and delivery now run on D1 and a separate cloud queue.
  Grouping, quiet hours, muted trips, historical cutoffs, current membership,
  session expiry and reaction Undo keep the existing behavior. Guards reject
  stale eligibility; delivery leases, bounded retry/backoff and stable tags
  handle duplicates and ambiguous sends. Scheduled recovery dispatches durable
  pending rows; test notifications dispatch after their database commit. The
  existing web-push library encrypts/signs payloads while bounded Worker fetch
  handles transport without redirects. Workerd tests decrypt payloads and verify
  VAPID signatures against synthetic keys, with all traffic intercepted. They
  cover concurrent grouping, revocation, rollback, interrupted leases, lost
  responses and provider failures. The complete compiled OpenNext Worker also
  passes scheduled grouping, encrypted queue delivery and duplicate suppression.
  `WANDERLUST_PUSH_ENABLED=false` keeps real delivery inert until deliberately
  enabled. No real notification was sent or real signing key transferred.
- Public fetching has separate Node/Worker implementations with shared URL/IP
  validation. Worker checks cover every redirect, source restrictions, byte
  caps, abort deadlines, credentials and private/reserved literals. The Worker
  uses public global `fetch` with `global_fetch_strictly_public`, never a private
  service/VPC/origin binding. See [Cloudflare's network boundary](https://blog.cloudflare.com/workers-environment-live-object-bindings/)
  and [compatibility flag](https://developers.cloudflare.com/workers/configuration/compatibility-flags/#global-fetch-strictly-public).
  Provider-side DNS/network behavior still needs staging verification; local
  mocked requests do not establish that boundary.
- D1 batches were checked for rollback and competing optimistic updates.
  A zero-row conditional UPDATE does **not** abort a batch. The conversion must
  explicitly fail its guard inside the batch before committing associated
  writes/activity, and recheck permissions and relevant versions. A prototype
  constraint guard admitted one competing mutation and rejected the other.
  This strategy protects converted application writes and background processing.

The detailed execution record and local proof programs are in the project
workspace's `research/cloudflare-migration-2026-11-14/`. The owning migration
plan is `CLOUDFLARE-MIGRATION-PLAN.md` in that workspace. These private workspace
documents are not supplied by a normal GitHub clone.

## Export a completed backup

Use a completed, consistent backup containing `wanderlust.sqlite` and its
matching `uploads/`. Do not export a running data directory. First arrange the
documented write freeze and backup during an authorized rehearsal/cutover.

```sh
npm run export:cloudflare -- /private/path/to/completed-backup /private/path/to/new-export
```

The new directory must not exist. It receives `database.sql`, only referenced
uploads (including avatars), and a table/object fingerprint manifest. This
includes private auth/session data: keep it out of Git and public build logs.
The source is opened read-only. Missing referenced files fail the export, and
no completion manifest is written for an incomplete export. Failed partial
output is retained for inspection; choose a new destination for the retry.

SQL is for an empty, isolated target. It deliberately has no `DROP` or
`CREATE IF NOT EXISTS` statements that could hide an accidental existing
database. Preserve migration history and compare fingerprints after import.
Statements over D1's SQL limit fail locally and require a reviewed import using
bound parameters; never truncate the data. Inserts are ordered by foreign-key
dependencies because remote imports may commit statement batches separately.
Cycles or external dependencies fail for explicit review.

## Verified historical import and recovery rehearsal

On November 15, a completed November 14 backup was copied read-only from Hooli.
Its original database and 61 media objects were hashed before and after the
rehearsal. Application migrations 007/008 were applied only to an offline copy;
all 23 pre-existing data-table fingerprints stayed unchanged. Its final schema
matched the current Node schema. No live database or Hooli service was changed.

The first remote import exposed child-first insertion failing foreign-key
checks. D1 rolled that import back completely, confirmed by inspecting the
empty target. After correcting dependency order, the isolated D1 import passed.
The verifier compared the schema, foreign keys, every table fingerprint, typed
values, explicit rowids and sequence high-water marks: 26 tables, 227 rows.
All 61 private R2 objects were downloaded and compared by byte length and SHA256.

Recovery used only those cloud readbacks to assemble a SQLite/media backup.
Re-exporting it reproduced the source SQL hash, table fingerprints and object
hashes exactly. This proves that historical backup's cloud round trip; it does
not establish D1 Time Travel recovery or acceptance through a deployed app.
Final cutover still requires a fresh consistent snapshot after all writers stop.

Operator commands, from a clean GitHub checkout with Node 22 and Wrangler auth:

```sh
npm run export:cloudflare -- PREPARED_COMPLETED_BACKUP NEW_PRIVATE_EXPORT
npx wrangler d1 execute EXACT_EMPTY_DATABASE --remote --env '' --file NEW_PRIVATE_EXPORT/database.sql
npx tsx scripts/verify-cloudflare-import.ts PREPARED_COMPLETED_BACKUP/wanderlust.sqlite EXACT_DATABASE NEW_PRIVATE_DB_READBACK
npx tsx scripts/transfer-cloudflare-media.ts NEW_PRIVATE_EXPORT EXACT_PRIVATE_BUCKET NEW_PRIVATE_MEDIA_READBACK
```

Use exact resource names and inspect the account/target before execution. The
readback verifier requires no active writers. The media transfer requires a
private bucket with no active writers, since CLI uploads are not conditional.
Existing objects are read and compared, never deliberately overwritten. Keep
all exports/readbacks private; SQL and SQLite files contain auth/session data.
Partial directories are not completed backups. Never reuse an output path.

After full schema/data verification, check that `d1_migrations` and
`cloudflare_write_guards` are absent. Apply the exact contents of
`migrations/cloudflare/0002_atomic_write_guards.sql`, then create the ledger:

```sql
CREATE TABLE d1_migrations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT UNIQUE,
  applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL
);
INSERT INTO d1_migrations(name) VALUES ('0001_application_baseline.sql');
INSERT INTO d1_migrations(name) VALUES ('0002_atomic_write_guards.sql');
```

This adopts the already verified application schema; it does not replay 0001.
Use a Wrangler config naming the exact database ID and setting `migrations_dir`
to `migrations/cloudflare`. `wrangler d1 migrations list` must report no pending
migrations. Never fall back to the top-level Node SQLite migration directory.
Revisit this procedure if the current cloud schema advances beyond 0002.

## Auth and external services

Preserve magic links and six-digit codes. Do not add Google/Apple sign-in or
change the signup gate as part of the infrastructure conversion. First email
verification of a legacy unverified account must keep its identity and trips
while allowing Better Auth's ownership protections to retire old credentials.

Use separate staging/production resources and hosted GitHub builds. Keep Hooli
development credentials working. Gemini and server Places/Routes credentials
currently have an IP restriction; browser Maps uses website referrers. The
new website domain only addresses browser restrictions. Choose and verify
production server authentication before enabling paid provider requests.

The Google Cloud dashboard was inspected in project `wanderlust-lance-2026`:
Gemini and server Places/Routes are restricted to Hooli's egress IP; browser
Maps permits Hooli's HTTPS URL and localhost. No key values were displayed and
no restrictions were changed. Preferred next setup: separate production
credentials, keep the development keys intact, restrict each key to its APIs,
and store server credentials only as Worker secrets. Decide and verify the
server restriction/authentication method before creating those credentials.
Browser referrers should include only approved production/staging origins;
adding `wanderlust.day` cannot fix server egress restrictions.

## Historical implementation checklist (superseded by the current checkpoint)

1. Verify actual provider behavior for public fetch, Images, Google APIs and
   email. Preserve Hooli development credentials; use separate cloud secrets.
2. Verify the configured hosted GitHub deployment and protect staging access.
   Keep email, public signup and both job gates off until their activation
   checks are complete.
3. Use the verified historical import/adoption/recovery procedure for the final
   fresh snapshot; verify the imported data through the protected staging app.
4. Exercise real auth, collaborator isolation, sharing/revocation, photos, Scout
   and notifications on staging. Account for new-origin notification opt-in.
5. Prepare the concrete write freeze, final backup/restore and DNS cutover for
   `wanderlust.day`. Hooli stays a development box. After cloud writes start,
   rollback requires reconciliation, never a return to stale Hooli data.

Workers Paid, CLI access and isolated staging resources are prepared. The
historical D1/R2 import, schema adoption and cloud-readback recovery passed
November 15. Actual inbox delivery, live-provider checks, protected staging
access, the first hosted redeployment, fresh final-data transfer and release
remain outstanding.
No real messages, Google credential changes,
DNS changes, Hooli changes or public deployment have occurred.

Dependency audit: npm reports three moderate findings in the OpenNext
glob/minimatch dependency chain. Its automatic fix proposes a breaking adapter
downgrade. Do not apply that blindly; review an upstream-compatible fix before
production. The existing app packages were not upgraded by this migration.
