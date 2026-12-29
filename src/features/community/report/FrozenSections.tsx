import { Check, Link2 } from "lucide-react";
import { LOG_ICON } from "./LogWorkDialog";
import { ProofOfWork, ReportSection } from "./ProofOfWork";
import { useShotUrls } from "./report-api";
import { TimeSpent } from "./TimeSpent";
import { type FrozenReport, SECTION } from "./report-data";

/** A finalized week as the client gets it (25e–g), read-only. Every word comes from the frozen JSON. */
export function FrozenSections({ report: r }: { report: FrozenReport }) {
  const shots = useShotUrls(r.highlights.map((h) => h.shot).filter((p): p is string => !!p));
  const nextLines = r.next
    .split("\n")
    .map((l) => l.replace(/^\s*[•\-*]\s*/, "").trim())
    .filter(Boolean);
  return (
    <>
      <ReportSection
        n={1}
        title={SECTION.proof}
        heading={`${r.numbers.replies} ${r.numbers.replies === 1 ? "reply" : "replies"} across ${r.numbers.platforms.length} ${r.numbers.platforms.length === 1 ? "platform" : "platforms"}`}
      >
        <ProofOfWork numbers={r.numbers} />
        {/* Hours as they were when it was finalized (none on reports from before 15 Dec). */}
        {r.numbers.minutes > 0 && (
          <TimeSpent numbers={r.numbers} showHours={r.showHours} finalized />
        )}
      </ReportSection>

      {r.highlights.length > 0 && (
        <ReportSection
          n={2}
          title={SECTION.highlights}
          heading="Our best conversations and what came of them"
        >
          <ol className="flex flex-col gap-3">
            {r.highlights.map((h, i) => {
              const Icon = LOG_ICON[h.platform];
              const url = h.shot ? shots.data?.get(h.shot) : undefined;
              return (
                <li
                  key={i}
                  data-testid="frozen-highlight"
                  className="flex flex-col gap-4 rounded-tile border border-line p-4 md:flex-row"
                >
                  <div className="flex min-w-0 flex-1 flex-col gap-2.5">
                    <h3 className="flex items-center gap-2 text-body-sm font-medium">
                      <Icon size={16} aria-hidden="true" />
                      {h.where}
                    </h3>
                    {h.quote && (
                      <blockquote className="border-l-2 border-line pl-3 text-body-sm text-muted">
                        “{h.quote}”
                      </blockquote>
                    )}
                    <p className="text-small font-medium text-muted">
                      {h.quote ? "Our reply" : "What we did"}
                    </p>
                    <p className="text-body-sm">{h.reply}</p>
                    {h.outcome && (
                      <p className="inline-flex items-start gap-1.5 self-start rounded-control bg-status-approved px-2.5 py-1.5 text-small font-medium text-fresh">
                        <Check size={14} aria-hidden="true" className="mt-0.5 shrink-0" />
                        {h.outcome}
                      </p>
                    )}
                    {h.url && (
                      <a
                        href={h.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-11 max-w-full min-w-0 items-center gap-1.5 self-start text-small text-muted-strong hover:text-ink md:min-h-0"
                      >
                        <Link2 size={14} aria-hidden="true" />
                        <span className="truncate">{h.url.replace(/^https:\/\//, "")}</span>
                      </a>
                    )}
                  </div>
                  {url && (
                    <img
                      src={url}
                      alt={`Screenshot: ${h.where}`}
                      className="h-44 w-full rounded-tile border border-line object-cover object-top md:w-32"
                    />
                  )}
                </li>
              );
            })}
          </ol>
        </ReportSection>
      )}

      {r.themes.length > 0 && (
        <ReportSection
          n={3}
          title={SECTION.themes}
          heading="Common topics in this week’s conversations"
        >
          <ul className="flex flex-col gap-4">
            {r.themes.map((t) => (
              <li key={t.title} className="flex flex-col gap-1 border-l-2 border-ink pl-3.5">
                <p className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <span className="text-body font-medium">{t.title}</span>
                  {t.count > 0 && (
                    <span className="text-small text-muted">
                      {t.count} {t.count === 1 ? "conversation" : "conversations"}
                    </span>
                  )}
                </p>
                {t.text && <p className="text-body-sm text-muted-strong">{t.text}</p>}
              </li>
            ))}
          </ul>
        </ReportSection>
      )}

      {(r.rising.length > 0 || r.ideas.length > 0) && (
        <ReportSection
          n={4}
          title={SECTION.ideas}
          heading="Based on what people searched for and asked"
        >
          <div className="grid gap-4 md:grid-cols-2">
            {r.rising.length > 0 && (
              <div className="flex flex-col gap-2 rounded-tile bg-soft/50 p-4">
                <h3 className="text-body-sm font-medium">Searches on the rise</h3>
                <ul className="flex flex-col gap-1.5">
                  {r.rising.map((x) => (
                    <li key={x.query} className="flex justify-between gap-3 text-body-sm">
                      <span>{x.query}</span>
                      <span className="font-medium text-fresh">{x.growth}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {r.ideas.length > 0 && (
              <div className="flex flex-col gap-2 rounded-tile bg-soft/50 p-4">
                <h3 className="text-body-sm font-medium">Post ideas</h3>
                <ul className="list-disc pl-5 text-body-sm">
                  {r.ideas.map((x) => (
                    <li key={x}>{x}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </ReportSection>
      )}

      {nextLines.length > 0 && (
        <ReportSection n={5} title={SECTION.next} heading="What we’ll work on next week">
          <ul className="list-disc rounded-tile bg-tint-you py-3.5 pr-4 pl-9 text-body-sm">
            {nextLines.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        </ReportSection>
      )}
    </>
  );
}
