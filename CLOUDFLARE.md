# Cloudflare migration — in progress

## Current checkpoint — November 15, 2026

Protected final-domain testing is approved. Production now has eight encrypted
auth, email, Google and notification-signing secrets, independently listed by
Wrangler. The new production email token grants only account Email Sending Edit;
its value and the existing approved Google values were directly transferred into
encrypted Worker fields and cleared from agent memory. Hooli keys are untouched.
This release enables production email, signup and Scout behind the approved
all-traffic Access restriction. Push remains off pending new-origin opt-in/testing.
Lance approved replacing the two parked apex A records and attaching wanderlust.day
for protected testing, plus a bounded email/invitation batch to the primary Gmail
and existing test alias. Public removal of Access remains a separate final step.
The earlier gated-bootstrap statements below describe the setup sequence.

Live staging Google Places UI Kit rendered restaurant photos, address, opening
hours, website and phone. Restaurant/Scout locations remain reviewable; when their
addresses disagree, conservative automatic pinning does not silently choose one.

Production is not public yet. The staging deployment at commit `4cb0915` passed
GitHub checks (run 43750657092) and Cloudflare hosted build
`ef329911-0249-440e-8908-93cebf7caa9d` in 4m7s, active version prefix `68b37d7b`.
All application source and hosted build inputs are in GitHub. Hooli remains
development only; preserve its checkout, services, credentials and local data.

Live staging acceptance now verifies magic-link and email-code sign-in, reload
session persistence, original trip membership, invited-account verification and
acceptance, and separate private-trip creation. The inviter cannot open the
recipient's independent trip. A signed-out read-only share shows its dated stops
and the working "Plan your own trip" link reaches normal signup/sign-in.
The requested quieter sign-in labels are visually verified on the unlocked form.

Two bounded Scout requests completed with real Google credentials. Closing the
app while the second showed progress and reopening displayed its persisted result;
the exact tab-close timestamp was not captured. Saved ideas remain reviewable
until accepted. Places, manual/automatic pinning and browser Maps work. The
first-selected-manual-pin zoom fix was reproduced on the deployed bundle and now
centers Victoria at zoom 14. A synthetic JPEG uploaded through the app and rendered
in the detail/card views. HEIF/orientation and live push remain unverified. The
existing Routes endpoint has no caller in the current UI; no new feature was added.

Sign-in emails reached Gmail Inbox with SPF, DKIM and DMARC passing. The one test
invitation reached Spam despite passing authentication. Final-domain invitation
delivery must be checked before calling email launch acceptance complete.

Production preparation created separate `wanderlust-production` D1
(`ccd5bed6-4bcc-45d6-b240-929b317f007c`), private
`wanderlust-production-uploads` R2, and `wanderlust-production-scout` /
`wanderlust-production-push` queues. Cloud migrations 0001/0002 are installed in
the production database. `--env production` is configured with all gates off,
no workers.dev/preview URL and no custom-domain route. A fresh completed backup
was copied with all 73 source hashes verified and signing keys excluded. Its
production D1 readback matches every table fingerprint, rowid and sequence:
26 tables/245 rows. All 71 referenced R2 objects were uploaded and independently
downloaded with matching bytes/hashes. There are no queued/running Scout jobs,
pending notifications or old-origin push subscriptions in this snapshot.

The private Worker was bootstrapped from GitHub commit `46e314a` after GitHub
run 43752515952 passed; bootstrap version is
`5316fb03-2301-4b17-882a-51d28b3b348f`. Its GitHub connection now watches
`codex/cloudflare-production`, with preview builds disabled and the existing
restricted Cloudflare-managed build token. The build runs typecheck, tests and
`npm run build:cloudflare -- --env production`; deploy applies production D1
migrations, then `npx wrangler deploy --env production`. A push to this branch
is an explicit production promotion; ordinary migration work stays on staging.
The first fully hosted production redeployment must still be verified.

Fresh encrypted production auth and VAPID secrets are installed; Google and
email secrets remain pending. Lance approved temporary all-traffic Access for
existing Cloudflare account members, now applied to production via Access app
`820ac2ab-357c-456f-bd75-aea79095e1f1`. Public cutover remains pending. Hooli's
backup maintenance is released (0), Git is clean, and its services are preserved.

Staging enables email, open signup and Scout behind all-traffic Cloudflare Access;
push remains disabled. Production release authorization, new-origin session/push
expectations and release policy must be settled on a concrete prepared release.
The following dated checkpoints explain earlier work; current facts above prevail.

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

## Next implementation steps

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
