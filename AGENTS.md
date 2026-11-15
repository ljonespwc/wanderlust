# Wanderlust

The approved features are in `docs/SPEC.md`; the technical plan is in
`docs/TECHNICAL-PLAN.md` on the canonical host. These private project notes are
excluded from GitHub; a fresh clone uses README.md and the current request.
This is an independent travel-planning app with verified-email public signup.

- Production: https://wanderlust.day on Cloudflare. GitHub release branches,
  verification and recovery instructions are in `CLOUDFLARE.md`.
- Canonical development checkout: `/Users/lanceclone/dev/wanderlust` on Hooli.
  Preserve its source, services, data and credentials during cloud operations.
  Production must never depend on files or processes on either Mac.
- Local review workspace: `/Users/lancejones/Documents/ChatGPT/Wanderlust`.
  Its `app/` folder is a source transfer mirror, not a second runtime.
- Read the installed Next.js documentation before framework-specific changes.
- Inspect Git status before edits. Preserve saved trips and user changes.
- Never include credentials, enrollment tokens, databases, uploads, or logs in Git.
- Verify all application source is tracked before pushing. Ignore runtime data
  directories by their root path, never the legitimate `src/app/api/data` route.
- Keep regression tests; retire one-off fixture/import scripts from the active app.
- Keep the app loopback-only during development. Do not change other Hooli services.
- Run typecheck, tests, and a production build. Use temporary databases for tests.
- AI proposes; people accept. Never fabricate human reactions, bookings, or sources.
- Record completed work and remaining acceptance checks in BUILD-STATUS.md.

- The Hooli app on port 3226 is development. Apply requested development changes
  there after checks when that is the task's target. Cloudflare production releases
  use the GitHub branch documented in `CLOUDFLARE.md`; changing Hooli does not
  publish production. Respect the current request's deployment authorization.
- The separate preview on port 3326 is retired at Lance’s request. Preserve its data and do not restart it as part of the normal workflow. Continue using isolated data for automated tests.

- Public user-facing address: https://wanderlust.day. The separate Hooli development
  address remains https://hooli.tailafc156.ts.net (Funnel HTTPS 443 to loopback 3226).
  Preserve that development route and the existing unrelated Hooli route on 8443.
