import { api } from "@/server/http";
import { getProjectDetail, upsertDevice } from "@/server/services/projects";

export const GET = api<{ id: string }>(async ({ ctx, actor, params }) => {
  const d = await getProjectDetail(ctx, actor, params.id);
  return { devices: d.devices, profile: d.profile };
});
export const POST = api<{ id: string }>(async ({ ctx, actor, params, body }) => ({ device: await upsertDevice(ctx, actor, params.id, body) }), { status: 201 });
