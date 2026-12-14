# Changelog

## 0.2.0

- Reworked responsive interface, release overview, guided project form and health screen.
- Added actual Chromium capture/storage verification, per-remote-capture connection, capture metadata, and explicit blocked asset errors.
- Added bounded full-page capture, CSS selector masks, five selectable responsive presets, more flexible URL paths and configurable pixel tolerance.
- Replaced browser-canvas comparison with bounded server-side PNG decoding/encoding, dimension-aware diffs and tile summaries.
- Added retry incomplete results, project rename/config edit before initial approval, archive/restore, staging-to-production verification rule.
- Kept existing Netlify Blobs namespace and auth contract. No Neon migration or new runtime npm packages.
- Added local tests, real screenshots and updated deployment/Claude/LevelUp documentation.
