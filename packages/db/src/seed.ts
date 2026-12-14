import { randomBytes } from "node:crypto";
import { closeDb, getDb } from "./client";
import { runMigrations } from "./migrate-lib";
import { DEMO_USERS, seedDemo } from "./seed-lib";

let password = process.env.SEED_DEMO_PASSWORD;
let generated = false;
if (!password) {
  password = randomBytes(12).toString("base64url") + "9a";
  generated = true;
}
const fixtureBaseUrl = process.env.FIXTURE_BASE_URL ?? "http://localhost:4400";
const db = getDb();
await runMigrations(db);
const res = await seedDemo(db, { password, fixtureBaseUrl });
console.log(
  JSON.stringify(
    {
      msg: "DEMO seed complete (fictional data, development only)",
      org: res.orgId,
      project: res.projectId,
      fixtureBaseUrl,
      accounts: DEMO_USERS.map((u) => `${u.email} (${u.projectRole})`),
      password: generated ? `${password}  <- generated; set SEED_DEMO_PASSWORD to choose your own` : "from SEED_DEMO_PASSWORD",
    },
    null,
    2,
  ),
);
await closeDb();
