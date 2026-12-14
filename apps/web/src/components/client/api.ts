"use client";

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) {
    super(message);
  }
}

export async function apiFetch<T = unknown>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(path, {
    method: opts.method ?? (opts.body !== undefined ? "POST" : "GET"),
    headers: opts.body !== undefined ? { "content-type": "application/json" } : undefined,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    credentials: "same-origin",
  });
  const text = await res.text();
  const data = text ? (JSON.parse(text) as unknown) : {};
  if (!res.ok) {
    const err = (data as { error?: { code?: string; message?: string; details?: unknown } }).error;
    let msg = err?.message ?? `Request failed (${res.status})`;
    if (Array.isArray(err?.details) && err.details.length && (err.details[0] as { message?: string }).message) {
      msg += ": " + (err.details as { path?: string; message?: string; reason?: string }[]).slice(0, 3).map((d) => (d.path ? `${d.path} — ${d.message}` : (d.message ?? d.reason))).join("; ");
    }
    throw new ApiError(res.status, err?.code ?? "ERROR", msg, err?.details);
  }
  return data as T;
}
