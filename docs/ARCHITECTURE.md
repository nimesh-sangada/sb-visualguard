# V2 architecture

```mermaid
flowchart TD
  U[Reviewer / Developer] --> UI[Netlify static UI]
  UI --> API[Authenticated Netlify API function]
  API --> B[(Strongly consistent Netlify Blobs)]
  UI --> J[Netlify background function: 202 dispatch]
  J --> B
  J --> R[Isolated remote Chromium: one session per capture]
  R --> T[Approved production or staging website]
  R --> J
  J --> C[Node PNG comparison and layout findings]
  C --> B
  UI --> API
```

Metadata and artifacts share the same existing storage namespace. The existing workspace key is updated with conditional ETag writes. Existing V1 records are read with defaults for new optional fields. An approved baseline and capture configuration are immutable. The PNG engine decodes Chromium 8-bit RGB/RGBA non-interlaced PNG with checksum and pixel limits, calculates max-channel RGB differences, pads differing dimensions without rescaling, and writes an RGB diff plus tile-based region summaries. Browser sessions are rotated per remote screenshot. Local trusted fixture reuses Chromium. Job progress is stored per result, with an execution deadline check between captures, a stale-run abandonment mechanism, and retry of only incomplete captures. A 202 does not prove job execution. The single workspace serializes runs; retry retains baseline and successful artifacts. Provider failures remain visible.

System health creates a small background probe that captures fixture PNG, writes it, reads it back and checks a SHA-256 hash. Configuration assertions are shown separately from the real probe.

Live workflow: production reference -> approved baseline -> candidate UAT (optional) -> review -> deploy externally -> production verification -> explicit baseline promotion. Staging comparisons cannot promote to production. No site-side plugin is required for public websites that permit the isolated browser.

Limits: 12 captures/run, 20 projects, 100 runs, 12 MP/8000 px full page, 3.5 MB per PNG, one active capture. Remote sessions and network limits are provider-specific. No DB migration in V2. Storage remains workspace JSON plus binary artifacts; use a relational database when scaling beyond this bounded pilot.
