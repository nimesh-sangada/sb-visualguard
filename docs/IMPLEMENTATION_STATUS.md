# Implementation status

Implemented and locally verified: auth roles, project creation, fixture rendering with Chromium, background run workflow (local adapter), persistent workspace CAS, pixel comparison, DOM checks, image artifacts, review/rejection/assignment, audit, promotion, JSON report, date range control and data-derived recommendation.

Implemented but cloud unverified: Netlify Functions/Background Functions, Netlify Blobs adapter, remote CDP provider connection, deployment config. Operator must configure secrets and browser service. Live site mode is disabled by default and blocked until dedicated network controls are verified. Remote browser service not included. Deployment is not performed.

Future milestones: individual SSO and project membership; real cloud smoke tests; network egress validation; full-page screenshots and masking; required element rules; richer region detection; automatic retry, durable queue and cancellation; retention, archival, scheduling, email/chat integration, multi-tenant features. See original master prompt for longer-term vision.
