import { closeDb, getDb } from "./client";
import { BootstrapError, bootstrapAdmin } from "./bootstrap";

/**
 * Bootstrap the first real organization and Super Admin from a terminal (safe for production).
 * Usage:
 *   ADMIN_EMAIL=you@company.com ADMIN_NAME="Your Name" ADMIN_PASSWORD='...' ORG_NAME="Social Beat" pnpm admin:create
 * On Netlify (no terminal) use the /setup page with SETUP_TOKEN instead. Further users are invited from Settings → People.
 */
const db = getDb();
try {
  const result = await bootstrapAdmin(
    db,
    { email: process.env.ADMIN_EMAIL ?? "", name: process.env.ADMIN_NAME ?? "", password: process.env.ADMIN_PASSWORD ?? "", orgName: process.env.ORG_NAME ?? "" },
    { onlyIfEmpty: false, source: "cli" },
  );
  console.log(JSON.stringify({ msg: "Super Admin created", ...result }));
} catch (e) {
  console.error(`admin:create — ${e instanceof BootstrapError ? e.message : String(e)}${e instanceof BootstrapError && e.code !== "INVALID" ? " Nothing changed." : ""}`);
  process.exitCode = 1;
} finally {
  await closeDb();
}
