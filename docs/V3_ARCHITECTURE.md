# V3 architecture

```mermaid
flowchart TD
 A[Admin / individual developer] --> B[Netlify UI]
 B --> C[API authentication and project access]
 C --> D[Neon PostgreSQL metadata: versioned JSONB]
 C --> E[Background capture job]
 E --> F[Isolated remote Chromium]
 F --> G[Authorized real website]
 E --> H[Internal PNG comparison service]
 H --> I[Private Netlify Blobs: baseline, current, diff]
 H --> D
 C --> I
 D --> J[Scoped approvals and data-driven recommendation]
```

Page/device baseline entries point at immutable run/result IDs. Reviewer promotion replaces only selected entries, and compare/retry checks prevent stale reference promotion. Project assignment is checked before state, report, artifact, run, page and bundle actions. No screenshot is sent to a PNG vendor. Neon data model is bounded JSONB with CAS, not normalized SQL tables.
