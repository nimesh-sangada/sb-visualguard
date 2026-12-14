import { expect, test } from "@playwright/test";
import { asUser, PASSWORD } from "./helpers";

test("unauthenticated API access is rejected", async ({ request }) => {
  const r = await request.get("/api/projects");
  expect(r.status()).toBe(401);
});

test("cross-origin mutation is rejected (CSRF origin check)", async ({ request }) => {
  const r = await request.post("/api/auth/login", { data: { email: "pm@visualguard.local", password: PASSWORD }, headers: { origin: "https://evil.example" } });
  expect(r.status()).toBe(403);
});

test("other-tenant user cannot see Demo Realty projects, runs or artifacts", async ({ browser }) => {
  const pm = await asUser(browser, "pm@visualguard.local");
  const projects = await (await pm.request.get("/api/projects")).json();
  const demo = projects.projects.find((p: { name: string }) => p.name === "Demo Realty website");
  const runs = await (await pm.request.get(`/api/projects/${demo.id}/runs`)).json();
  const runId = runs.runs[0].id;
  const results = await (await pm.request.get(`/api/runs/${runId}/results`)).json();
  const artifactId = results.results.find((c: { job: { artifactId: string | null } }) => c.job.artifactId).job.artifactId;
  expect((await pm.request.get(`/api/artifacts/${artifactId}/access`)).status()).toBe(200);

  const outsider = await asUser(browser, "outsider@other-agency.local");
  expect((await outsider.request.get(`/api/projects/${demo.id}`)).status()).toBe(404);
  expect((await outsider.request.get(`/api/runs/${runId}`)).status()).toBe(404);
  expect((await outsider.request.get(`/api/artifacts/${artifactId}/access`)).status()).toBe(404);
  const list = await (await outsider.request.get("/api/projects")).json();
  expect(list.projects.some((p: { id: string }) => p.id === demo.id)).toBe(false);
  // forged signed URL
  expect((await outsider.request.get(`/api/artifacts/${artifactId}/raw?exp=9999999999&sig=forged`)).status()).toBe(404);
});

test("viewer cannot create runs; developer cannot open project creation", async ({ browser }) => {
  const viewer = await asUser(browser, "viewer@visualguard.local");
  const projects = await (await viewer.request.get("/api/projects")).json();
  const demo = projects.projects.find((p: { name: string }) => p.name === "Demo Realty website");
  const envs = await (await viewer.request.get(`/api/projects/${demo.id}/environments`)).json();
  const r = await viewer.request.post(`/api/projects/${demo.id}/runs`, { data: { environmentId: envs.environments[0].id }, headers: { origin: "http://localhost:3000" } });
  expect(r.status()).toBe(403);
  const dev = await asUser(browser, "dev@visualguard.local");
  await dev.goto("/projects/new");
  await expect(dev.getByRole("heading", { name: "Not allowed" })).toBeVisible();
});
