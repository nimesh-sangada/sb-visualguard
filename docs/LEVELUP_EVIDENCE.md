# SB AI LevelUp reviewer evidence

Based on earlier LevelUp feedback for SB ReviewLoop (not a confirmed VisualGuard-specific rubric): proper custom subdomain, password protection, 7/30/90/All time selector, clear decision line, specific recommendation based on actual data, and client-safe branding if external. No claim of acceptance. This pilot is internal; do not share externally without approval.

| Reviewer expectation | Implementation / evidence |
|---|---|
| Dedicated HTTPS subdomain | Netlify custom domain setup; suggested `sb-visualguard.sbprism.com` subject to approval |
| Password protected | Real reviewer/developer login and signed cookie; unauthenticated API returns 401 |
| 7 / 30 / 90 days / All time | Functional overview range selector |
| One-line decision | Decide which website and page needs review before the next release |
| Specific next action | Computed from latest run results, includes project + path + viewport and direct link |
| Real/sample evidence | Fictional fixture rendered in real Chromium; pixel diffs and DOM findings are computed, not hardcoded |
| Internal name | Internal use only; get client approval or rebrand before external sharing |

## Capture after deployment

1. Screenshot login page including real custom domain/address bar. Do not show credentials.
2. Sign in as reviewer; create Demo Realty, capture and approve baseline. Run broken fixture and return to Overview. Keep the issue pending or rejected. Screenshot the overview with date range dropdown visible, decision statement, actual counts, and the recommendation naming Demo Realty /contact-us / Mobile. Do not submit an empty dashboard.
3. Open target and screenshot actual diff and DOM overlap finding. Optionally capture fixed rerun and report separately. Do not claim fixture is a client website. Existing local screenshots are illustrative of implemented functionality but are not proof of deployed domain.

Suggested submission wording: SB VisualGuard helps the QA/PM team decide which website pages and devices require fixes or approval before a release. The recommendation is calculated from actual screenshot comparisons and DOM findings. Demo Realty is a fictional test fixture. Internal use only.
