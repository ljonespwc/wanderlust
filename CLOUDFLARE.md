# Cloudflare migration — in progress

This branch starts from `ed933437f1081c12c7f38c49f7991d50f581db2b`.
It is preparation for migrating production off Hooli; it is **not deployable
production software yet**. Hooli's development checkout and running services
have not been changed. Do not merge or point the real domain here until the
remaining runtime conversion and data rehearsal pass.

## Build and local preview

Use Node 22 (`nvm use`), then `npm ci` and `npm run build:cloudflare`.
OpenNext 1.20.17 preserves Next.js 16.4.5 and the current application routes.
Wrangler 4.162.0 runs the generated Worker with `npm run preview:cloudflare`.
The configuration is a local migration check: Images and a placeholder R2
bucket are emulated by Wrangler. No production database, existing object
bucket, email credential, queue, custom domain, or public Worker route is bound.

OpenNext's production build passed on November 14, 2026. In local workerd,
the homepage, health route, and email-configuration route return HTTP 200.
The final bundle selects Cloudflare Images/R2 and no longer fails loading
native Sharp. The data route still returns 500: local SQLite, DNS-pinned Node
fetching, and polling workers still need their Cloudflare implementations.
A successful bundle does not establish application compatibility.

The normal Node build retains Sharp and local files. Cloudflare's build uses
explicit module replacement before Next's TypeScript path resolution. This is
deliberately limited to image processing and uploads. All image consumers,
including pasted-link previews and Scout image inputs, use those adapters.
Private media routes retain authorization and no-store headers; trip access
and avatar visibility are checked again after asynchronous object reads.
Paired upload failures clean up completed writes without saving media records.

Build/test outside iCloud-managed Documents when files are offloaded. The
verified temporary checkout for this run was
`/private/tmp/wanderlust-cloudflare-build-20261114`; it contains no live data.
The durable source is this Git branch, not that disposable directory.

`scripts/cloudflare-checks.yml` is the prepared GitHub-hosted Linux workflow
for migration-branch pushes and pull requests. GitHub rejected publication
under `.github/workflows/` because the current CLI authorization lacks the
`workflow` scope. Authorization is pending with Lance. Once granted, move the
template there, allow `.github/` in `.gitignore`, push, and verify the run. It
has read-only repository permission, no cloud credentials, and no deploy step.
CI is **not active yet**. A passing workflow would establish build/regression
checks only, not staging acceptance.

## Verified migration prerequisites

- Existing application: 345 baseline tests and TypeScript passed.
- Final branch: **352/352 tests**, TypeScript, normal Node production build,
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
- Better Auth 1.7.19 magic links and email codes were exercised in workerd with
  local D1 and a fake inbox. Both methods signed into the same verified account;
  token and code replays were rejected. This proves library compatibility,
  not the still-unconverted app hooks or real email delivery.
- D1 batches were checked for rollback and competing optimistic updates.
  A zero-row conditional UPDATE does **not** abort a batch. The conversion must
  explicitly fail its guard inside the batch before committing associated
  writes/activity, and recheck permissions and relevant versions. A prototype
  constraint guard admitted one competing mutation and rejected the other.
  This strategy is not yet applied to the application's mutations.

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
bound parameters; never truncate the data. A tested cloud import/restore of
real data and R2 object verification remain required before production cutover.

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

1. Convert database access and the existing auth hooks to asynchronous D1.
   Preserve IDs, memberships, signup gates, legacy-account verification,
   optimistic versions, Undo, activity, and all eight migration records.
   Prove competing mutations roll back their dependent writes atomically.
2. Replace Node DNS-pinned fetch with a reviewed Workers SSRF-safe fetch path.
   Preserve redirect validation, private-address rejection, deadlines and caps.
3. Replace Scout/notification polling processes with durable queue leases,
   idempotent writes, retries, cancellation and scheduled recovery. Preserve
   all user-facing feature behavior; do not disable features to obtain a build.
4. Complete Workers Paid/CLI access, isolated D1/R2/Queues resources, secrets,
   approved Google access, and email sending-domain configuration. Do not
   expose the R2 bucket or staging data publicly. Keep email/signup off until
   their existing gates are deliberately activated and verified.
5. Complete hosted GitHub deployment controls, rehearse a completed backup import
   into protected staging, compare table/object fingerprints, and verify auth,
   collaborator isolation, sharing/revocation, photos, Scout and notifications.
6. Prepare the concrete cutover, write freeze, final backup/restore and DNS
   result for `wanderlust.day`. Hooli remains a development box. After the new
   service accepts writes, rollback requires reconciliation, never blindly
   returning traffic to an older Hooli database.

Workers Paid purchase, account/CLI access, actual inbox delivery, the remaining
runtime/data conversion, protected staging, restore rehearsal, and release
remain outstanding. No real messages were sent and no cloud resource, Google
credential, DNS record, or Hooli service was changed by this work.

Dependency audit: npm reports three moderate findings in the OpenNext
glob/minimatch dependency chain. Its automatic fix proposes a breaking adapter
downgrade. Do not apply that blindly; review an upstream-compatible fix before
production. The existing app packages were not upgraded by this migration.
