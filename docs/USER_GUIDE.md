# User guide

## Roles

| Role | Can |
|---|---|
| Super Admin | Manage org members and invites, view audit/workers/storage, create projects, request audited support access to a project |
| Project Admin / PM | Configure the project, manage members, run captures, review, approve baselines, promote |
| QA / Reviewer | Run captures, assign, approve/reject findings, approve baselines, promote |
| Developer | Run captures, comment, mark findings ready for review — cannot approve or promote |
| Viewer | Read-only access to the project and reports |

## 1. Create a project
Projects → **New project**: client name, project name, authorized production URL (HTTPS), optional UAT URL, and the pages (paths). Default viewports: Desktop 1440×900, Tablet 768×1024, Mobile 390×844 (Chromium viewports, not physical devices). Only these origins can ever be captured.

## 2. Configure (Project → Configuration)
- **Pages** — add or disable route keys. A route maps onto every environment.
- **Environments** — add UAT/staging; their origins become authorized.
- **Devices** — add custom viewports or disable defaults.
- **Capture & thresholds** — full page vs viewport, readiness selector, consent button, max height, stability checks, pixel colour threshold (not a % of pixels), ignore/review thresholds, intentional overlays, extra critical selectors. Saving creates a new revision; changing capture-affecting settings makes old baselines *incompatible* until you recapture.
- **Masks & required elements** — mask truly dynamic regions with a reason; required elements raise a critical finding when missing.
- **Members** — assign roles; toggle separation of duties.

## 3. Capture and approve a baseline
Before the website is updated: **Capture baseline** → choose environment/pages/devices → start. When it completes, open the run, check the captures, and **Approve baseline** with a reason. Failed or unstable captures cannot be approved.

## 4. Update the website
Deploy your change as usual (FTP, WordPress update, CI…). VisualGuard is not involved and never changes the site.

## 5. Run a comparison
**Run comparison** → same environment (before/after) or UAT vs the production baseline → release label, notes, optional commit/change ID. The summary shows the capture count and baseline version. Progress updates live; a failed capture is never reported as "no change".

## 6. Review results
The run page shows a page × device matrix with diff state, changed %, and the top finding. Filter by device or by *Changes / Failed / Approved*. Release status is derived: **Blocked** (unresolved critical/high), **Incomplete** (failed/incompatible/no baseline), **Pending review**, **Ready to release**.

## 7. Compare workspace
Open any result:
- Modes: **Side by side** (synchronised scroll/zoom), **Slider** (keyboard-accessible), **Diff only**, **Baseline**, **Current**. Keys `1`–`5`.
- Zoom `+` `-` `0` (fit); drag to pan; `f` full screen.
- `[` / `]` jump between changed regions; toggle region and mask overlays. Blue boxes show the selected finding's element and the obstructing element.
- Findings panel: severity, evidence strength (hit-test, geometry, pixel, browser), pre-existing label, description and raw evidence.
- Decisions: **Approve change** (intentional), **Request fix** (with reason), **Mark ready for review** (developer), per-finding approve/request changes/resolve/reopen, severity override with reason, assignment, comments and activity history.

## 8. Fix and rerun
Developers fix the site and use **Rerun failed** or **Rerun all** — a new immutable run against the *same* baseline. Earlier runs and decisions are kept.

## 9. Promote and report
When results are approved, select them under **Promote approved changes to baseline** and confirm with a reason. A new immutable baseline version becomes active; older versions remain under **Baselines** and can be re-activated (this never rolls back the website).
Use **Report** (print/save as PDF), **CSV**, or **Share** (expiring read-only link).

## Review inbox
Findings assigned to you, ready for review, or all open — from each project's latest comparison run (older runs are marked superseded).

## Tips
- Prefer stable `data-testid` selectors for required elements, masks and overlays.
- Keep masks narrow; masked pixels are not compared.
- A visual change is not automatically a defect — approve intentional content changes.
