# Wanderlust production regression — November 15, 2026

Production is live at https://wanderlust.day. Lance approved public launch, then
requested additional production regression testing. No blocking defect was found
in the paths exercised. This is live-path evidence, not a claim of exhaustive QA.

## Verified on the production domain

| Area | Live check and result |
| --- | --- |
| Public entry | Cookie-free HTTPS homepage 200; normal signed-out email form; signup enabled. |
| Access boundary | Anonymous session is null; private data returns 401. Staging still redirects to Cloudflare Access. |
| Magic link | Production emails reached Gmail Inbox; scanner-safe landing required Continue; sign-in and reload session persistence passed. |
| Email code | Test recipient received and used its six-digit code; account became email-verified. |
| Invitation | Delivery reached Inbox with SPF, DKIM and DMARC passing. Wrong primary account had to switch. Recipient joined only the test trip. |
| Account isolation | Recipient homepage showed one invited trip; independent D1 query confirmed one membership and no original-trip memberships. |
| Existing data | Primary account displayed its three original trips, covers and avatar. Final import had independently matched all 26 tables/245 rows and 71 R2 objects before test writes. |
| Scout and maps | One approved production research job completed on attempt 1 without error; saved museum matched through Places and rendered at Victoria zoom 14 in browser Maps. |
| Manual capture/media | Synthetic JPEG uploaded through the real idea form and rendered privately and on the deliberately published test page. |
| Comments | A synthetic private comment saved and appeared on the private idea. |
| Plan | Created November 16 test day; added two stops; removed museum from Plan while preserving it in Ideas; re-added it with a changed time. |
| Calendar persistence | Changed the date using the calendar field to November 17; reload retained the date and both stops. |
| Reactions/filter | Love saved; D1 independently confirmed it; Loved filter showed only the museum. Filter restored afterward. |
| Read-only sharing | Published one selected stop with a synthetic public caption/photo, excluding the museum. A separate signed-out browser displayed the date and selected content with no edit controls. |
| Shared privacy | Private description sentinel and private comment sentinel were absent; excluded museum was absent; public caption was present. Photo rendered at 640×480. |
| Signup from share | Active Plan your own trip link opened the normal email signup/sign-in form in the signed-out browser. |
| Private photo access | Direct private photo URL in the signed-out browser returned Please sign in to continue. |
| Share revocation | Stop sharing made the old page unavailable and the former public photo URL return This trip page is unavailable. Original private trip/ideas stayed intact. |
| Device notifications | Approved production push release, Chrome opt-in and device test passed. Two authorized sends each completed on attempt 1; Lance confirmed seeing the second. |
| Test cleanup | Production test trip/account and dependent data removed. Test images deleted from private R2 and verified absent. Reload shows the original trips; non-test D1 fingerprints are unchanged. |

Before cleanup, the independent D1 read showed two test ideas, two planned stops, saved date
2026-11-17, one test comment, one Love, and public_share_enabled=0.

## Test data and evidence

- Trip: Production launch test, `b8a32359-6905-4a0e-abe4-3f78a335d876`.
- Manual idea: Production photo check, `8e41edc0-615e-499d-bbdc-4730ff14bbe6`.
- Day: `7d992a4f-b483-4f27-9c77-7d81b0e3dec9`.
- Production Scout job: `f2e95225-12b8-44fe-8fd5-054755e30d36`.
- Recipient: approved Gmail alias, display name Launch Test Friend.
- No original trip was edited. All listed test data and the alias account were removed at Lance's request after verification; old test shares are unavailable.
- Evidence screenshots: production-signed-in.png, production-scout-map.png,
  production-recipient-isolation.png, production-public-sign-in.png,
  production-access-removed.png, production-public-share-privacy.png.

Primary and recipient sign-in/invitation messages were checked through Gmail;
values of codes, magic links and share tokens are omitted from this report.
The older staging invitation was Spam, while the final-domain invitation was Inbox.
Inbox placement for these messages does not guarantee placement for every recipient.

## Automated and staging coverage

GitHub run 43757489141 passed for public-launch record commit 211f485: typecheck,
413 tests, Node production build and Cloudflare build. The application code is
unchanged from 904a89b. Documentation-only follow-ups do not introduce app changes.

Staging additionally verified an invited account creating its own independent
trip, denial of the inviter's direct navigation to that trip, Scout results visible
after closing/reopening the app, first-manual-pin zoom and Google Places UI Kit.
These are staging checks, not additional production claims.

## Cleanup completed

The production cleanup removed one trip, two ideas, one day/two stops, one comment,
one reaction, one Scout job/candidate, one invitation/share page, ten activity
rows, the alias user and two completed test-notification delivery records. The
real notification subscription is retained. The test photo and thumbnail were
removed from R2 and independently verified absent.

Staging cleanup also removed its two acceptance trips, test alias, dependent data
and ten test-image objects. Guarded D1 batches and foreign-key checks passed;
non-test business data fingerprints matched before and after in both environments.
Local cleanup removed 193 inventoried fixture/state/probe/log paths. Source code,
automated tests, migration backups and durable audit reports were preserved.
Evidence: production-notifications-enabled.png and production-clean-home.png;
sanitized cleanup-production.json, cleanup-staging.json and cleanup-local.json
are in the desktop workspace's migration research folder.

Notification release f656aa0 passed GitHub run 43768933218 and deployed production
version 48844fdb-53c2-4291-a180-4558c73a5f6c. Both authorized push sends were marked
sent after one attempt. Lance confirmed the second appeared on his Mac.

## Coverage limits
- This was desktop browser testing, not a full mobile Safari/Android device matrix.
- HEIF/EXIF orientation, every flight/train/booking variant, external-provider
  failure cases, and every Scout workflow were not re-exercised live in production.
- Existing automated tests cover many of those logic/error paths, but are not a
  substitute for device-specific or every-provider live tests.
- No load, penetration, or disaster-recovery restore was performed on live production.
  Historical isolated cloud round-trip recovery and final import verification are
  documented separately. Do not restore stale Hooli data over current cloud writes.

These limits are not observed launch failures. Further targeted checks should
follow actual changes, reported issues, or explicit device-testing requests.
