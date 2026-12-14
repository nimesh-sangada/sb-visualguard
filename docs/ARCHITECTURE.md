# Netlify architecture

The Netlify-specific implementation supersedes the original Next.js/Neon/Redis architecture for the pilot. Use a single static frontend plus Netlify Functions; the browser is remote to avoid shipping Chromium in a serverless bundle.

```mermaid
flowchart TD
  A[Reviewer or developer] --> B[Netlify static dashboard]
  B --> C[API function: auth, projects, run creation, reviews]
  C --> D[(Netlify Blobs: workspace state + PNG evidence)]
  B --> E[Background Function: run capture]
  E --> D
  E --> F[Trusted Chromium CDP service over WSS]
  F --> G[Inline fictional fixture or authorized website]
  F --> H[Viewport PNG, DOM rules, Canvas pixel diff]
  H --> E
  B --> C
  C --> I[Data-derived recommendation and release gate]
```

1. API verifies signed HTTP-only cookie; review changes restricted to reviewer.
2. CAS via `getWithMetadata` + `onlyIfMatch`/`onlyIfNew` prevents lost workspace writes; one job globally, immutable run config and baseline pointer. New run queued before dispatch. Duplicate dispatch claims are CAS-protected.
3. Background function starts remote CDP session; each page/device gets a fresh browser context. Captures viewport PNG, inspects DOM geometry and actual hit-test. Pixel comparison uses separate blank browser context and Canvas RGB distance >24 per channel (maximum channel difference); stores exact changed-pixel count and a bounding box. No AI inference.
4. Poll strong-consistency state every 2.5s while running. Failed screenshots are explicit errors, not passes. Review records and baseline changes are audited.
5. Approved baseline is a pointer to immutable run artifacts. CAS checks current pointer to prevent stale promotions. A run can be promoted only when capture complete and all comparison changes approved or unchanged.

A stale queued job can be abandoned after 60 seconds; running jobs after 16 minutes. Manually restart a new run; no durable queue or auto-retry in pilot. Browser provider session limits must cover the sequential run. If one session expires, errors remain visible. Netlify deploy previews should use separate VG_STORE_NAME and credentials.
