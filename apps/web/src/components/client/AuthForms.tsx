"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { btnClass, Field, inputClass } from "../ui";
import { apiFetch } from "./api";

export function LoginForm() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        try {
          await apiFetch("/api/auth/login", { body: { email, password } });
          router.push("/");
          router.refresh();
        } catch (err) {
          setError((err as Error).message);
          setBusy(false);
        }
      }}
    >
      <Field label="Work email" htmlFor="email">
        <input id="email" name="email" type="email" autoComplete="username" required className={inputClass} value={email} onChange={(e) => setEmail(e.target.value)} />
      </Field>
      <Field label="Password" htmlFor="password">
        <input id="password" name="password" type="password" autoComplete="current-password" required className={inputClass} value={password} onChange={(e) => setPassword(e.target.value)} />
      </Field>
      {error ? (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">
          {error}
        </p>
      ) : null}
      <button type="submit" className={`${btnClass("primary", "lg")} w-full`} disabled={busy}>
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Sign in
      </button>
    </form>
  );
}

export function AcceptInviteForm({ token }: { token: string }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        try {
          await apiFetch("/api/auth/accept-invite", { body: { token, password, name: name || undefined } });
          router.push("/login?invited=1");
        } catch (err) {
          setError((err as Error).message);
          setBusy(false);
        }
      }}
    >
      <Field label="Your name (optional)" htmlFor="name">
        <input id="name" className={inputClass} value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label="Choose a password" htmlFor="pw" hint="At least 12 characters with letters and numbers.">
        <input id="pw" type="password" autoComplete="new-password" required minLength={12} className={inputClass} value={password} onChange={(e) => setPassword(e.target.value)} />
      </Field>
      {error ? <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p> : null}
      <button type="submit" className={`${btnClass("primary", "lg")} w-full`} disabled={busy}>
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Activate account
      </button>
    </form>
  );
}

export function SetupForm({ requireToken }: { requireToken: boolean }) {
  const router = useRouter();
  const [f, setF] = useState({ setupToken: "", orgName: "", name: "", email: "", password: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <form
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        try {
          await apiFetch("/api/setup", { body: f });
          router.push("/login?setup=1");
        } catch (err) {
          setError((err as Error).message);
          setBusy(false);
        }
      }}
    >
      {requireToken ? (
        <Field label="Setup token" htmlFor="setupToken" hint="The SETUP_TOKEN value from your hosting environment variables.">
          <input id="setupToken" type="password" autoComplete="off" required className={inputClass} value={f.setupToken} onChange={set("setupToken")} />
        </Field>
      ) : null}
      <Field label="Organization name" htmlFor="orgName">
        <input id="orgName" required maxLength={120} className={inputClass} value={f.orgName} onChange={set("orgName")} />
      </Field>
      <Field label="Your name" htmlFor="adminName">
        <input id="adminName" required maxLength={120} autoComplete="name" className={inputClass} value={f.name} onChange={set("name")} />
      </Field>
      <Field label="Work email" htmlFor="adminEmail">
        <input id="adminEmail" type="email" required autoComplete="username" className={inputClass} value={f.email} onChange={set("email")} />
      </Field>
      <Field label="Password" htmlFor="adminPassword" hint="At least 12 characters with letters and numbers.">
        <input id="adminPassword" type="password" required minLength={12} autoComplete="new-password" className={inputClass} value={f.password} onChange={set("password")} />
      </Field>
      {error ? <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p> : null}
      <button type="submit" className={`${btnClass("primary", "lg")} w-full`} disabled={busy}>
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Create Super Admin
      </button>
    </form>
  );
}
