import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { contactPage, homePage, HOUSE_SVG, probePage, projectsPage, VARIANTS, VARIANT_DESCRIPTIONS, type Variant } from "./pages.js";

if (process.env.NODE_ENV === "production" || process.env.APP_ENV === "production" || process.env.APP_ENV === "staging") {
  console.error("The Demo Realty fixture is a development/test tool and refuses to run in production/staging.");
  process.exit(1);
}

const require = createRequire(import.meta.url);
const fontDir = join(dirname(require.resolve("@fontsource/inter/package.json")), "files");

let variant: Variant = (VARIANTS as readonly string[]).includes(process.env.FIXTURE_VARIANT ?? "")
  ? (process.env.FIXTURE_VARIANT as Variant)
  : "good";

function send(res: ServerResponse, status: number, body: string | Buffer, type: string, extra: Record<string, string> = {}) {
  res.writeHead(status, { "content-type": type, "cache-control": "no-store", ...extra });
  res.end(body);
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > 10_000) throw new Error("body too large");
    chunks.push(c as Buffer);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export function createFixtureServer() {
  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://fixture.local");
      const p = url.pathname;
      if (p === "/__fixture/state") return send(res, 200, JSON.stringify({ variant, variants: VARIANT_DESCRIPTIONS }), "application/json");
      if (p === "/__fixture/variant" && req.method === "POST") {
        const body = JSON.parse((await readBody(req)) || "{}") as { variant?: string };
        if (!body.variant || !(VARIANTS as readonly string[]).includes(body.variant)) return send(res, 400, JSON.stringify({ error: "unknown variant" }), "application/json");
        variant = body.variant as Variant;
        return send(res, 200, JSON.stringify({ variant }), "application/json");
      }
      if (p === "/__fixture/redirect-private") return send(res, 302, "", "text/plain", { location: "http://127.0.0.1:6379/" });
      if (p === "/__fixture/probe") return send(res, 200, probePage(), "text/html; charset=utf-8");
      if (p.startsWith("/fonts/")) {
        const name = p.slice("/fonts/".length);
        if (!/^inter-latin-(400|700)-normal\.woff2$/.test(name)) return send(res, 404, "not found", "text/plain");
        return send(res, 200, await readFile(join(fontDir, name)), "font/woff2", { "cache-control": "public, max-age=31536000" });
      }
      if (p === "/assets/house.svg") return send(res, 200, HOUSE_SVG, "image/svg+xml");
      if (p === "/" ) return send(res, 200, homePage(variant), "text/html; charset=utf-8");
      if (p === "/contact-us") {
        if (variant === "failure") return send(res, 500, "<!doctype html><h1>500 Internal Server Error</h1>", "text/html; charset=utf-8");
        return send(res, 200, contactPage(variant), "text/html; charset=utf-8");
      }
      if (p === "/projects") return send(res, 200, projectsPage(variant), "text/html; charset=utf-8");
      if (p === "/favicon.ico") return send(res, 204, "", "image/x-icon");
      return send(res, 404, "<!doctype html><h1>Not found</h1>", "text/html; charset=utf-8");
    } catch (e) {
      send(res, 500, "fixture error", "text/plain");
      console.error(e);
    }
  });
}

const isMain = import.meta.url === `file://${process.argv[1]}`;
if (isMain) {
  const port = Number(process.env.FIXTURE_PORT ?? 4400);
  const host = process.env.FIXTURE_BIND ?? "127.0.0.1";
  createFixtureServer().listen(port, host, () => {
    console.log(JSON.stringify({ msg: "Demo Realty fixture listening (fictional site)", url: `http://${host}:${port}`, variant }));
  });
}
