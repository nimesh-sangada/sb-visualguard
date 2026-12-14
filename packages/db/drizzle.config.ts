import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/schema.ts",
  out: "./migrations",
  dbCredentials: { url: process.env.DATABASE_URL || process.env.NETLIFY_DB_URL || "postgresql://visualguard:visualguard@localhost:5432/visualguard" },
  strict: true,
});
