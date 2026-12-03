import type { ReactNode } from "react";
import { InfoTip } from "./InfoTip";

/** White card, 1 px line border, radius 12, padding 16–24. Optional title row + ⓘ + action. */
export function Card({
  title,
  subline,
  info,
  action,
  children,
  className = "",
}: {
  title?: string;
  /** A line under the title (06e: "You’re 3rd of 5 on …"). */
  subline?: ReactNode;
  info?: string;
  action?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <section className={`rounded-card border border-line bg-surface p-4 md:p-6 ${className}`}>
      {(title || action) && (
        <header className="mb-4 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          {/* shrink-0: a wide action (e.g. two links) wraps below instead of squeezing the title */}
          <div className="flex shrink-0 flex-col gap-1">
            <div className="flex items-center gap-2">
              {title && <h2 className="text-card">{title}</h2>}
              {info && <InfoTip text={info} label={`About ${title ?? "this card"}`} />}
            </div>
            {subline}
          </div>
          {action}
        </header>
      )}
      {children}
    </section>
  );
}
