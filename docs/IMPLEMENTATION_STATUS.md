# V2 implementation status

- Original code upgraded in place: Node CDP engine, Netlify functions and Blobs namespace retained.
- Functional changes: full-page / viewport captures, CSS masks, device presets, URL path queries, bounded 12 captures, server-side PNG comparison with dimension handling, tile summaries, capture metadata, stricter critical asset errors, actual health probe, per-remote-capture sessions, retry incomplete captures, project edit/archival, production/UAT promotion separation, redesigned responsive UI and data-driven recommendation.
- Local verification: unit tests, original fixture API journey, full-page fixture capture. See V2 test results for UI and HTTP navigation status.
- Cloud verification pending: dependency install, actual function bundling and execution, Blobs service, provider credentials and authorized external-site browser capture. No Netlify deployment performed.
- Deferred: Neon relational database, individual accounts, project membership, sitemap crawl, scheduled jobs, PDF report, retention/purge, client portal, private UAT browser worker, automatic CI release gate. JSON export remains.
