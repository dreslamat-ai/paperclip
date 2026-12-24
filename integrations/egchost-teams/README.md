# EGCHOST Teams: first-run package

This working branch is based on `fc09a601b1c2bc523dfef8a1bc3395b8af14aed2`, a public upstream reference checkout. It is not the source of record for the running Teams image. Nothing here is registered with the public app or deployed.

## In code now

- Four-step Arabic RTL wizard, save/resume, manual browse of all eight teams, up to five custom role suggestions, and an empty path. A single catalog supplies options, review and server-side starter planning. Keyboard focus and loading/failure states are handled; no draft data is written to browser storage.
- EGCHOST brand stylesheet and reusable, permission-filtered outer navigation for existing screens. The approved prototype remains the design reference for screen contents. This slice implements the wizard and shared shell, not replacement data views for dashboard, projects, tasks, chat, inbox, members, roles, reports, notifications, import, client portal or settings. Portal, scheduled notifications, live reports, import, and the agent pilot remain off.
- Normalized server-command planner. Input is limited to fixed IDs, names and bounded labels. Server recomputes every proposed resource from catalog/version. The store can create only a first workspace, planning notes, one optional starter project, up to three unassigned starter tasks, and a receipt. A note named after an agent does not create an agent, grant or membership. The first workspace's owner relationship must use the existing verified enrollment path; this code does not create or elevate an identity.

## Adapter contract before staging

`createOnboarding()` defaults to off; do not put an HTTP endpoint on top of it until the deployment owner verifies the public overlay and its route authorization. An HTTP adapter should use the overlay's authenticated, verified principal and existing CSRF/mutation protections. It must not construct a session from body or query fields, persist unverified email claims, return internal error details, or use a client-supplied owner or workspace ID. Use same-origin calls, no-store and a small body limit. Use server-generated correlation for error logging without draft bodies. Version the route and turn it off at both route registration and feature-entry points unless enabled in authenticated staging.

`withLockedEnrollment(principalId, callback)` must acquire a per-enrollment lock within the database transaction that performs all reads/writes; use row-level locking or equivalent with an explicit uniqueness invariant for one onboarding receipt per verified enrollment. Admission decisions have to remain stable across concurrent invite acceptance and workspace creation, not only across wizard clients. The overlay must implement these operations with the same transaction and use only database primitives or services that accept that transaction. Never call the existing upstream agent-onboarding endpoint or write agent/platform-role rows.

- `getEnrollmentState()` derives current invite, membership and enrollment state; a caller's claimed new-owner status is not authoritative. `completed_owner` must confirm it is still appropriate to disclose that one workspace; cleared/revoked ownership does not replay a receipt.
- `getDraft()/saveDraft()/clearDraft()` are scoped to that enrollment. Draft CAS version must be checked under the lock, not in the browser. Set retention for abandoned drafts and keep names/custom labels out of request logs.
- `createFirstWorkspace()` invokes the real authenticated enrollment primitive for this actor inside the lock. It must preserve owner/activation semantics and never accept a target workspace. `saveRoleNotes()` writes plain planning notes only and does not create platform roles. `createStarterProject()/createUnassignedTasks()` scope by both workspace and project, use safe initial status, no assignment, no enqueue or outbound notifications. Role labels in tasks are plain suggestions only.
- `recordReceipt()` and draft cleanup share the same transaction. Persist the normalized equality receipt privately; return only the permitted workspace ID. Duplicate same-plan requests, even from independent tabs, replay one receipt. A conflicting request never provisionally overwrites or partially seeds the workspace. Transaction rollback is required on any failure. Treat a timeout as unknown until re-reading the receipt.
- `mountWizard(root,{ catalog,api,onDone,onIneligible })` accepts the authenticated overlay adapter; `mountShell(root,{ view,links,workspaceName,active,theme })` accepts existing view DOM and only server/host-router approved internal links. Pass `view` without rebuilding data; never pass routes a viewer cannot use. Actual read/write authorization still belongs to the owning routes and services.

## Local evidence

```sh
node --test integrations/egchost-teams/tests/onboarding.test.mjs
TEAMS_BROWSER_OUT=/tmp/teams-wizard-proof node integrations/egchost-teams/tests/browser-smoke.mjs
```

The tests use Node 22+ and a local Chromium for the browser suite (`CHROME_BIN` can select the binary), no fixture calls go outside localhost. The Node test store demonstrates expected lock/retry/rollback behavior, but proves no production SQL, authorization or image parity. Authenticated staging and the full fork CI have not run. This folder is not a deployable image or a production patch by itself.

Cairo Arabic font and EGCHOST wordmark match the verified Teams public branding assets. Cairo's SIL Open Font License is included in `assets/Cairo-OFL.txt` (Google Fonts, `ofl/cairo/OFL.txt`). The EGCHOST wordmark is for this EGCHOST review.
