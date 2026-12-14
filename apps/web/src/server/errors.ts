import { ZodError } from "zod";

export class AppError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

export const notFound = (what = "Resource") => new AppError(404, "NOT_FOUND", `${what} not found`);
export const forbidden = (msg = "You do not have permission to perform this action") => new AppError(403, "FORBIDDEN", msg);
export const unauthorized = () => new AppError(401, "UNAUTHENTICATED", "Sign in required");
export const conflict = (msg: string, details?: unknown) => new AppError(409, "CONFLICT", msg, details);
export const badRequest = (msg: string, details?: unknown) => new AppError(422, "VALIDATION_FAILED", msg, details);

export function toErrorBody(e: unknown): { status: number; body: { error: { code: string; message: string; details?: unknown } } } {
  if (e instanceof AppError) return { status: e.status, body: { error: { code: e.code, message: e.message, details: e.details } } };
  if (e instanceof ZodError) {
    return {
      status: 422,
      body: { error: { code: "VALIDATION_FAILED", message: "Invalid input", details: e.issues.map((i) => ({ path: i.path.join("."), message: i.message })) } },
    };
  }
  console.error(JSON.stringify({ level: "error", msg: "unhandled", err: String((e as Error)?.stack ?? e) }));
  return { status: 500, body: { error: { code: "INTERNAL", message: "Unexpected error" } } };
}
