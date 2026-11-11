# Wanderlust

The approved features are in `docs/SPEC.md`; the technical plan is in
`docs/TECHNICAL-PLAN.md` on the canonical host. These private project notes are
excluded from GitHub; a fresh clone uses README.md and the current request.
This is an independent private app for Lance and Tina.

- Canonical app: `/Users/lanceclone/dev/wanderlust` on Hooli.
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

- Apply Lance’s requested Wanderlust app changes to the live app on port 3226 after checks. Routine deployments and required web-service restarts for those requested changes are authorized; do not ask for separate approval each time.
- The separate preview on port 3326 is retired at Lance’s request. Preserve its data and do not restart it as part of the normal workflow. Continue using isolated data for automated tests.

- Shared user-facing address: https://hooli.tailafc156.ts.net (Funnel HTTPS 443 to live loopback port 3226). Preserve the separate existing Hooli route on 8443. Tina and Lance do not need client-side Tailscale.
