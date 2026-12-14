import { redirect, notFound as nextNotFound, forbidden as nextForbidden } from "next/navigation";
import type { Actor } from "./ctx";
import { AppError } from "./errors";
import { currentActor } from "./http";

/** For server components: resolve the actor or redirect to login. */
export async function requireActor(): Promise<Actor> {
  const a = await currentActor();
  if (!a) redirect("/login");
  return a;
}

/** Map service errors to Next.js page responses (404 / 403). */
export async function pageGuard<T>(p: Promise<T>): Promise<T> {
  try {
    return await p;
  } catch (e) {
    if (e instanceof AppError && e.status === 404) nextNotFound();
    if (e instanceof AppError && e.status === 403) nextForbidden();
    if (e instanceof AppError && e.status === 401) redirect("/login");
    throw e;
  }
}
