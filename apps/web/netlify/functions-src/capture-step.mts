// This file only runs on Netlify. Make sure the shared config resolves Netlify defaults
// (Netlify Database, Netlify Blobs, serverless Chromium) even if DEPLOY_TARGET was not set in the UI.
process.env.DEPLOY_TARGET ||= "netlify";

import { provisionChromiumBinaries } from "@sbvg/worker/chromium-pack";
import { configureDriveBrowser, createDriveHandler } from "@sbvg/worker/drive";

/**
 * Netlify Function: processes queued captures for one run within a single synchronous request
 * (Netlify Free: 60 s limit, 1024 MB). The open run page calls it repeatedly with a signed,
 * short-lived token until the run has no queued work left. See docs/NETLIFY_DEPLOYMENT.md.
 */
configureDriveBrowser({ mode: "serverless", serverlessBinDir: () => provisionChromiumBinaries() });
const handle = createDriveHandler({ budgetMs: 50_000 });

export default async (req: Request): Promise<Response> => handle(req);
