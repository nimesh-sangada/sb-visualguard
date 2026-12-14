import Link from "next/link";
import { cx } from "./ui";

export function ProjectTabs({ projectId, active }: { projectId: string; active: "overview" | "baselines" | "settings" | "audit" }) {
  const tabs = [
    { key: "overview", label: "Overview & runs", href: `/projects/${projectId}` },
    { key: "baselines", label: "Baselines", href: `/projects/${projectId}/baselines` },
    { key: "settings", label: "Configuration", href: `/projects/${projectId}/settings` },
    { key: "audit", label: "Audit", href: `/audit?project=${projectId}` },
  ];
  return (
    <nav className="-mt-2 mb-6 flex gap-1 overflow-x-auto border-b border-line" aria-label="Project sections">
      {tabs.map((t) => (
        <Link
          key={t.key}
          href={t.href}
          aria-current={t.key === active ? "page" : undefined}
          className={cx("-mb-px whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium", t.key === active ? "border-brand text-ink" : "border-transparent text-muted hover:text-ink")}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
