import type { ReactNode } from "react";
import { LOG_ICON } from "./LogWorkDialog";
import { type PlatformCount, PLATFORM_LABEL } from "./report-rules";

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** One numbered section card of the report (25d): mono "1 · PROOF OF WORK", a heading, an optional badge. */
export function ReportSection({
  n,
  title,
  heading,
  badge,
  action,
  status,
  children,
  id,
}: {
  n: number;
  title: string;
  heading: string;
  badge?: ReactNode;
  action?: ReactNode;
  /** Below xl (no checklist rail): the section's checklist line. */
  status?: { text: string; done: boolean };
  children: ReactNode;
  id?: string;
}) {
  const headingId = `report-section-${n}`;
  return (
    <section
      id={id}
      aria-labelledby={headingId}
      className="flex flex-col gap-4 rounded-card border border-line bg-surface p-4 md:gap-5 md:p-6"
    >
      <header className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
        <div className="flex min-w-0 flex-col gap-1">
          <p className="mono-label text-muted uppercase">
            {n} · {title}
          </p>
          <h2 id={headingId} className="text-card">
            {heading}
          </h2>
          {status && (
            <p className="flex items-center gap-1.5 text-small text-muted xl:hidden">
              <span
                aria-hidden="true"
                className={`size-2 rounded-full ${status.done ? "bg-fresh" : "bg-amber"}`}
              />
              {status.text}
            </p>
          )}
        </div>
        {(badge || action) && (
          <div className="flex flex-wrap items-center gap-2">
            {badge}
            {action}
          </div>
        )}
      </header>
      {children}
    </section>
  );
}

export type ProofNumbers = {
  replies: number;
  fromCommunity: number;
  logged: number;
  days: number[];
  platforms: PlatformCount[];
  people: { name: string; count: number }[];
  highlights: number;
  repliedToUs: number;
  skipped: number;
};

/** Section 1 (25d): Replies · Platforms · Highlights · Replied to us, replies by day and by platform, who did them. */
export function ProofOfWork({ numbers: n }: { numbers: ProofNumbers }) {
  const maxDay = Math.max(1, ...n.days);
  const topDay = n.days.filter((d) => d === maxDay).length === 1 ? n.days.indexOf(maxDay) : -1;
  const maxP = Math.max(1, ...n.platforms.map((p) => p.count));
  const kpis = [
    {
      v: n.replies,
      l: n.replies === 1 ? "Reply" : "Replies",
      d: `${n.fromCommunity} in Community · ${n.logged} logged`,
    },
    {
      v: n.platforms.length,
      l: n.platforms.length === 1 ? "Platform" : "Platforms",
      d: n.platforms.map((p) => PLATFORM_LABEL[p.platform]).join(", ") || "None yet",
    },
    {
      v: n.highlights,
      l: n.highlights === 1 ? "Highlight" : "Highlights",
      d: "starred by the team",
    },
    { v: n.repliedToUs, l: "Replied to us", d: "from what happened next" },
  ];
  return (
    <div className="flex flex-col gap-6">
      <ul className="grid grid-cols-2 gap-3 md:grid-cols-4" aria-label="This week in numbers">
        {kpis.map((k) => (
          <li key={k.l} className="flex flex-col gap-1 rounded-tile bg-soft/50 p-3.5 md:p-4">
            <span className="text-kpi leading-none">{k.v}</span>
            <span className="text-body-sm font-medium">{k.l}</span>
            <span className="text-small text-muted">{k.d}</span>
          </li>
        ))}
      </ul>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <figure className="flex flex-col gap-3">
          <figcaption className="text-small font-medium text-muted">Replies by day</figcaption>
          <ol className="flex h-36 items-end gap-2 md:gap-3.5" aria-label="Replies by day">
            {n.days.map((v, i) => (
              <li
                key={DAYS[i]}
                className="flex h-full flex-1 flex-col items-center justify-end gap-1.5"
              >
                <span className="text-small text-muted-strong">{v}</span>
                <span
                  aria-hidden="true"
                  className={`w-full rounded-sm ${i === topDay ? "bg-flash" : "bg-ink"}`}
                  style={{ height: v ? `${Math.max(4, (v / maxDay) * 100)}%` : 0 }}
                />
                <span className="text-small text-muted">
                  <span aria-hidden="true">{DAYS[i]}</span>
                  <span className="sr-only">
                    {DAYS[i]}: {v}
                  </span>
                </span>
              </li>
            ))}
          </ol>
        </figure>
        <figure className="flex flex-col gap-3">
          <figcaption className="text-small font-medium text-muted">Replies by platform</figcaption>
          {n.platforms.length === 0 ? (
            <p className="text-body-sm text-muted">None yet.</p>
          ) : (
            <ul className="flex flex-col gap-2.5">
              {n.platforms.map((p) => {
                const Icon = LOG_ICON[p.platform];
                return (
                  <li key={p.platform} className="flex items-center gap-2.5 text-body-sm">
                    <Icon size={16} aria-hidden="true" className="shrink-0" />
                    <span className="w-20 shrink-0">{PLATFORM_LABEL[p.platform]}</span>
                    <span
                      aria-hidden="true"
                      className="h-1.5 flex-1 overflow-hidden rounded-full bg-soft"
                    >
                      <span
                        className="block h-full rounded-full bg-ink"
                        style={{ width: `${(p.count / maxP) * 100}%` }}
                      />
                    </span>
                    <span className="w-6 text-right">{p.count}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </figure>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-small text-muted">
        <p>{n.people.map((p) => `${p.name} ${p.count}`).join(" · ")}</p>
        {n.skipped > 0 && (
          <p>
            {n.skipped} skipped {n.skipped === 1 ? "post isn’t" : "posts aren’t"} counted
          </p>
        )}
      </div>
    </div>
  );
}
