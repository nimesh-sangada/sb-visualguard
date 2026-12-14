# V2 test results — 14 December 2026

Environment: Node 22.16.0, installed Chromium, local filesystem store, controlled fictional website. No production credentials or live Netlify deployment. Test data is not client data.

| Check | Result | Evidence |
|---|---|---|
| `npm test` | PASS 8/8 | Gate, configuration, authentication, conditional state, recommendation, retry, PNG decoding/encoding, tolerance and differing dimensions. |
| `npm run build` | PASS | Static source files checked. This is not a Netlify function bundle verification. |
| `npm run test:smoke` | PASS | 27 genuine Chromium screenshots across baseline, broken and fixed runs. Eight unaffected page/device pairs remained unchanged; mobile contact form overlap detected, reviewer rejection/assignment and release gate verified, fixed run passes. |
| `npm run test:fullpage` | PASS | Mobile homepage 390×1142, alternate page 390×844, 48.00% differing pixels, applied CSS selector mask, no stretch, default live mode gate verified. |
| `npm run test:navigation` | BLOCKED | Chromium refused HTTP navigation to controlled local test server: `net::ERR_BLOCKED_BY_ADMINISTRATOR`. This must be rerun on an unrestricted approved development machine. It is intentionally a real URL navigation test, not a mocked pass. |
| UI browser smoke | PASS (bridged local API) | Loaded actual app HTML/CSS/JS in Chromium. Browser network policy blocked direct navigation; test harness bridged fetch calls to actual local server via Python and loaded actual PNGs via data URLs. Login, health probe with screenshot write/read, project wizard, capture/approval, actual regression, recommendation, slider verified without JS page errors. Native browser HTTPS cookies, CSP, same-origin network behavior and deployed routing still require testing. |
| Netlify deployment | NOT RUN | No deployed function logs or credentials in this environment. |
| Remote CDP / external authorized website | NOT RUN | Requires actual trusted browser endpoint and approved network policy. No real client URLs tested. |

V2 screenshots are in `docs/screenshots-v2/`. The dashboard recommendation comes from an actual controlled fixture result: `#enquire covers #email` on `/contact-us`, mobile, 19.71% changed pixels. Old screenshots in `docs/screenshots/` are previous V1 evidence. These are local test screenshots, not submission evidence of deployed functionality.

NPM registry lookup failed due to DNS/network restrictions. No new dependency was added, and package-lock.json should be generated and committed on the user's machine. The Netlify cloud build must verify the existing Blobs package installation and function bundling.
