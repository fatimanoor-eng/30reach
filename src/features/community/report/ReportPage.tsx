import { ChevronLeft, ChevronRight, Clock, Copy, Download, List, Lock, Plus } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { addDays } from "date-fns";
import { Link, useNavigate, useParams } from "react-router";
import { PageHeader } from "../../../app/PageHeader";
import { BackLink } from "../../../components/BackLink";
import { BlipIdle } from "../../../components/blip/BlipPoses";
import { Button } from "../../../components/Button";
import { buttonClass } from "../../../components/button-class";
import { LoadError } from "../../../components/LoadError";
import { ResponsiveDialog } from "../../../components/ResponsiveDialog";
import { SkeletonCard } from "../../../components/Skeleton";
import { useToast } from "../../../components/toast-context";
import { useAuth } from "../../../lib/auth/auth-context";
import { firstNameFrom } from "../../../lib/client-rules";
import { useClient, useClientPath } from "../../../lib/useClient";
import { useIdeas } from "../../ideas/ideas-api";
import { useTeam } from "../../settings/settings-api";
import { useCommunityPosts } from "../community-api";
import { useTrendsChecks } from "../useSuggestions";
import {
  HighlightsSection,
  NextWeekSection,
  OpportunitiesSection,
  ThemesSection,
} from "./DraftSections";
import { FrozenSections } from "./FrozenSections";
import { LoggedList } from "./LoggedList";
import { LogWorkDialog } from "./LogWorkDialog";
import { exportReportPdf, PdfExportError } from "./pdf-assets";
import { ProofOfWork, ReportSection } from "./ProofOfWork";
import {
  draftThemes,
  isFinalizedError,
  type ReportRow,
  useCommunityLogs,
  useCommunityTime,
  useDeleteTime,
  useCommunityReports,
  useFreezeReport,
  useReportCleanup,
  useSaveDraft,
} from "./report-api";
import {
  buildFrozen,
  type CheckItem,
  type DraftData,
  type FrozenReport,
  readFrozen,
  reportChecklist,
  risingForReport,
  weekHighlights,
  finalizedBy,
  SECTION,
} from "./report-data";
import {
  dayKey,
  defaultWeek,
  formatDuration,
  parseDay,
  type TimeEntry,
  weekLabel,
  weekNumbers,
  weekLogList,
  weekOptions,
  weekPosts,
  weekTimeEntries,
} from "./report-rules";
import { AddTimeDialog } from "./TimeFields";
import { FINALIZED_TIME } from "./time-lock";
import { TimeSpent } from "./TimeSpent";
import { SlackDialog } from "./SlackDialog";

const SAVE_DELAY = 700;

/** The team's edits for one week: shown at once, saved a moment after the last change. */
function useDraft(week: string, row: ReportRow | undefined, ready: boolean) {
  const save = useSaveDraft();
  const toast = useToast();
  const [draft, setDraft] = useState<DraftData>({});
  const pending = useRef<{ week: string; data: DraftData } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const loadedFor = useRef<string | null>(null);

  // The latest save and toast, so `flush` stays the same function (a new one each render would run the
  // week-change clean-up below on every keystroke and save without waiting).
  const latest = useRef({ save, toast });
  useEffect(() => {
    latest.current = { save, toast };
  });
  const flush = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const p = pending.current;
    pending.current = null;
    if (p)
      latest.current.save.mutate(p, {
        onError: () =>
          latest.current.toast.show({
            title: "Your changes didn’t save. Try again.",
            pose: "error",
          }),
      });
  }, []);

  // Load the saved draft once per week (later refetches don't overwrite what's being typed).
  useEffect(() => {
    if (!ready || loadedFor.current === week) return;
    loadedFor.current = week;
    setDraft(row?.status === "draft" ? ((row.data as DraftData | undefined) ?? {}) : {});
  }, [week, row, ready]);

  // Save what's left when the week changes or the page closes.
  useEffect(() => flush, [week, flush]);

  const change = useCallback(
    (next: DraftData) => {
      setDraft(next);
      pending.current = { week, data: next };
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(flush, SAVE_DELAY);
    },
    [week, flush],
  );
  /** Drop a save that hasn't gone yet (Freeze stores the same edits itself). */
  const discard = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    pending.current = null;
  }, []);
  return { draft, change, discard, saving: save.isPending };
}

function Checklist({ items }: { items: CheckItem[] }) {
  return (
    <section
      aria-labelledby="report-checklist"
      className="flex flex-col gap-3.5 rounded-card border border-line bg-surface p-5"
    >
      <h2 id="report-checklist" className="text-body font-medium">
        This week’s report
      </h2>
      <ul className="flex flex-col gap-3">
        {items.map((c) => (
          <li key={c.n} className="flex items-start gap-2.5">
            <span
              aria-hidden="true"
              className={`mt-1.5 size-2 shrink-0 rounded-full ${c.state === "done" ? "bg-fresh" : "bg-amber"}`}
            />
            <span className="flex flex-col">
              <span className="text-body-sm font-medium">
                {c.n} · {c.title}
              </span>
              <span className="text-small text-muted">{c.status}</span>
            </span>
          </li>
        ))}
      </ul>
      <p className="text-small text-muted">
        Finalize it when it’s ready. That saves this week’s report as it is. You can still make next
        week’s.
      </p>
    </section>
  );
}

function EarlierWeeks({
  rows,
  current,
  name,
  onDownload,
}: {
  rows: ReportRow[];
  current: string;
  name: (id: string | null) => string;
  onDownload: (r: FrozenReport) => void;
}) {
  const path = useClientPath();
  const frozen = rows.filter((r) => r.status === "frozen" && r.week_start !== current);
  return (
    <section
      aria-labelledby="earlier-weeks"
      className="flex flex-col gap-2 rounded-card border border-line bg-surface p-5"
    >
      <h2 id="earlier-weeks" className="text-body font-medium">
        Earlier weeks
      </h2>
      {frozen.length === 0 ? (
        <p className="text-small text-muted">Finalized reports show up here.</p>
      ) : (
        <ul className="flex flex-col">
          {frozen.slice(0, 12).map((r) => {
            const data = readFrozen(r.data);
            return (
              <li key={r.id} className="flex items-center gap-2">
                <Link
                  to={path(`/community/report/${r.week_start}`)}
                  className="flex min-h-11 min-w-0 flex-1 flex-col justify-center py-1.5 hover:underline"
                >
                  <span className="text-body-sm font-medium">{weekLabel(r.week_start)}</span>
                  <span className="text-small text-muted">
                    {finalizedBy(name(r.frozen_by), r.frozen_at)}
                  </span>
                </Link>
                {data && (
                  <button
                    type="button"
                    onClick={() => onDownload(data)}
                    aria-label={`Download the report for ${weekLabel(r.week_start)}`}
                    className="inline-flex size-11 items-center justify-center rounded-control text-ink hover:bg-soft"
                  >
                    <Download size={16} aria-hidden="true" />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

const THEMES_ERROR = {
  rate_limited: "Blip needs a minute. Try again shortly.",
  no_posts: "Blip has nothing to read yet. Reply to a few posts this week first.",
  failed: "Blip couldn’t find clear topics this time. Try again, or add them yourself.",
} as const;

/**
 * The Community week report (Figma 25d draft, 25h empty week, 25e–g frozen, M25b phone). Team only.
 * A draft fills in from Community and the log; the team edits it; Freeze stores it for good, and from then on the
 * page, the PDF and the Slack text read only the frozen report.
 */
export function ReportPage() {
  const params = useParams();
  const navigate = useNavigate();
  const path = useClientPath();
  const toast = useToast();
  const client = useClient();
  const clientId = client.data?.id ?? null;
  const posts = useCommunityPosts();
  const logs = useCommunityLogs();
  const time = useCommunityTime();
  const deleteTime = useDeleteTime();
  const reports = useCommunityReports();
  const trends = useTrendsChecks(clientId);
  const team = useTeam();
  const ideas = useIdeas();
  const me = useAuth().user?.id ?? null;
  const freeze = useFreezeReport();
  useReportCleanup(clientId);

  const now = useMemo(() => new Date(), []);
  const options = useMemo(() => weekOptions(now), [now]);
  const frozenWeeks = useMemo(
    () =>
      new Set((reports.data ?? []).filter((r) => r.status === "frozen").map((r) => r.week_start)),
    [reports.data],
  );
  const asked = params.week ?? null;
  const askedOk =
    !!asked &&
    parseDay(asked)?.getDay() === 1 &&
    (options.includes(asked) || frozenWeeks.has(asked));
  const lastWeekActive = useMemo(() => {
    const last = options[1];
    return weekNumbers(posts.data ?? [], logs.data ?? [], last).replies > 0;
  }, [posts.data, logs.data, options]);
  const week = askedOk
    ? asked!
    : defaultWeek(now, { frozen: frozenWeeks, activeLastWeek: lastWeekActive });
  const row = reports.data?.find((r) => r.week_start === week);
  const frozen = row?.status === "frozen" ? readFrozen(row.data) : null;

  const { draft, change, discard } = useDraft(week, row, !!reports.data);
  const [logOpen, setLogOpen] = useState(false);
  // "+ Add time": open for a new entry (null) or to edit one.
  const [timeFor, setTimeFor] = useState<TimeEntry | null | undefined>(undefined);
  const [slackOpen, setSlackOpen] = useState(false);
  const [freezeOpen, setFreezeOpen] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [askError, setAskError] = useState("");

  const people = useMemo(() => new Map((team.data ?? []).map((m) => [m.id, m])), [team.data]);
  const name = useCallback(
    (id: string | null) => {
      const m = id ? people.get(id) : undefined;
      return m ? firstNameFrom(m.full_name, m.email) || "A teammate" : "Former member";
    },
    [people],
  );
  const fullName = (id: string | null) => {
    const m = id ? people.get(id) : undefined;
    return m?.full_name?.trim() || (m ? firstNameFrom(m.full_name, m.email) : "the team");
  };

  const allPosts = useMemo(() => posts.data ?? [], [posts.data]);
  const allLogs = useMemo(() => logs.data ?? [], [logs.data]);
  const allTime = useMemo(() => time.data ?? [], [time.data]);
  const weekLogItems = useMemo(() => weekLogList(allLogs, week), [allLogs, week]);
  const numbers = useMemo(
    () => weekNumbers(allPosts, allLogs, week, allTime),
    [allPosts, allLogs, week, allTime],
  );
  const timeEntries = useMemo(() => weekTimeEntries(allTime, week), [allTime, week]);
  const highlights = useMemo(
    () => weekHighlights(allPosts, allLogs, week, draft.order),
    [allPosts, allLogs, week, draft.order],
  );
  const rising = useMemo(() => risingForReport(trends.data ?? []), [trends.data]);
  const checklist = reportChecklist({ numbers, highlights, draft, rising: rising.length });
  const savedIdeas = useMemo(
    () =>
      (ideas.data ?? [])
        .map((i) => (i.note ?? "").split("\n")[0].trim())
        .filter((n) => n.length >= 4)
        .map((n) => n.slice(0, 120)),
    [ideas.data],
  );
  const weekPostIds = useMemo(() => weekPosts(allPosts, week).map((p) => p.id), [allPosts, week]);
  const liveNumbers = {
    ...numbers,
    people: numbers.people.map((p) => ({ name: name(p.id), count: p.count })),
    minutesPeople: numbers.minutesPeople.map((p) => ({ name: name(p.id), minutes: p.minutes })),
  };

  const asReport = (): FrozenReport =>
    buildFrozen({
      client: client.data?.name ?? "",
      week,
      posts: allPosts,
      logs: allLogs,
      time: allTime,
      draft,
      rising,
      personName: name,
      frozenBy: fullName(me),
    });

  async function pdf(report: FrozenReport, preview = false) {
    if (!client.data || pdfBusy) return;
    setPdfBusy(true);
    try {
      await exportReportPdf(report, client.data, preview);
    } catch (err) {
      // The real error, for whoever looks into it; the toast says what to do.
      console.error("[report pdf]", err);
      const updated = err instanceof PdfExportError && err.step === "code";
      toast.show({
        title: updated
          ? "30reach was updated since you opened this page. Reload it, then download the PDF again."
          : "Couldn’t make the PDF. Try again in a moment.",
        detail: updated
          ? undefined
          : "If it keeps happening, the details are in the browser console",
        pose: "error",
        action: updated ? { label: "Reload", onClick: () => window.location.reload() } : undefined,
      });
    } finally {
      setPdfBusy(false);
    }
  }

  async function askThemes() {
    if (!clientId || asking) return;
    setAsking(true);
    setAskError("");
    const res = await draftThemes(clientId, weekPostIds.slice(0, 100));
    setAsking(false);
    if ("error" in res) {
      setAskError(THEMES_ERROR[res.error]);
      return;
    }
    change({ ...draft, themes: res.themes, themesChecked: false });
  }

  function doFreeze() {
    // The report is built from the edits on screen; a draft save racing the freeze would fail against the frozen row.
    discard();
    freeze.mutate(
      { week, report: asReport() },
      {
        onSuccess: () => {
          setFreezeOpen(false);
          toast.show({
            title: "Report finalized. You can download the PDF or copy it for Slack.",
            pose: "success",
          });
          navigate(path(`/community/report/${week}`), { replace: true });
        },
        onError: () =>
          toast.show({
            title: "Couldn’t finalize the report. Nothing was lost, so try again.",
            pose: "error",
          }),
      },
    );
  }

  const back = (
    <BackLink fallback={{ label: "Community", to: path("/community") }} className="mb-2" />
  );
  const loading = !posts.data || !logs.data || !reports.data || !time.data;
  const failed = posts.isError || logs.isError || reports.isError || time.isError;

  if (failed) {
    return (
      <>
        {back}
        <PageHeader title="Week report" crumbs={["Community", "Week report"]} />
        <LoadError
          title="Couldn’t load the report"
          onRetry={() => {
            void posts.refetch();
            void logs.refetch();
            void time.refetch();
            void reports.refetch();
          }}
        />
      </>
    );
  }
  if (loading) {
    return (
      <>
        {back}
        <PageHeader title="Week report" crumbs={["Community", "Week report"]} />
        <div aria-busy="true" aria-label="Loading the report" className="flex flex-col gap-4">
          <SkeletonCard className="h-64" />
          <SkeletonCard className="h-48" />
        </div>
      </>
    );
  }

  const idx = options.indexOf(week);
  const older = idx >= 0 && idx < options.length - 1 ? options[idx + 1] : null;
  const newer = idx > 0 ? options[idx - 1] : null;
  const goWeek = (w: string) => navigate(path(`/community/report/${w}`));
  // Time alone is something to report too.
  const empty = !frozen && numbers.replies === 0 && numbers.minutes === 0;
  const todo = checklist.filter((c) => c.state === "todo" && c.n !== 1);

  const pill = (
    <span
      className={`rounded-full px-2.5 py-0.5 text-small font-medium ${frozen ? "bg-ink text-white" : "bg-tint-you text-ink"}`}
    >
      {frozen ? "Finalized" : "Draft"}
    </span>
  );
  const weekNav = (
    <div className="flex items-center gap-1">
      <button
        type="button"
        onClick={() => older && goWeek(older)}
        disabled={!older}
        aria-label="Earlier week"
        className="inline-flex size-11 shrink-0 items-center justify-center rounded-control text-ink hover:bg-soft disabled:opacity-30 md:size-9"
      >
        <ChevronLeft size={18} aria-hidden="true" />
      </button>
      <button
        type="button"
        onClick={() => newer && goWeek(newer)}
        disabled={!newer}
        aria-label="Later week"
        className="inline-flex size-11 shrink-0 items-center justify-center rounded-control text-ink hover:bg-soft disabled:opacity-30 md:size-9"
      >
        <ChevronRight size={18} aria-hidden="true" />
      </button>
      <p className="ml-1 min-w-0 flex-1 text-body-sm text-muted">
        {frozen
          ? `${finalizedBy(name(row!.frozen_by), row!.frozen_at)}. This is the version the client gets.`
          : empty
            ? "This fills in as the team replies to posts and logs work."
            : "Built from your replies in Community and the work you log. The client only sees the finalized PDF."}
      </p>
    </div>
  );

  const slackButton = (report: FrozenReport | null) => (
    <Button
      variant="secondary"
      icon={<Copy size={16} aria-hidden="true" />}
      onClick={() => setSlackOpen(true)}
      disabled={!report}
    >
      Copy for Slack
    </Button>
  );

  let actions: ReactNode;
  if (frozen) {
    actions = (
      <>
        {slackButton(frozen)}
        <Button
          icon={<Download size={16} aria-hidden="true" />}
          onClick={() => void pdf(frozen)}
          disabled={pdfBusy}
        >
          {pdfBusy ? "Making the PDF…" : "Download PDF"}
        </Button>
      </>
    );
  } else if (!empty) {
    actions = (
      <>
        <span className="hidden md:inline-flex">{slackButton(asReport())}</span>
        <span className="hidden md:inline-flex">
          <Button
            variant="secondary"
            icon={<Download size={16} aria-hidden="true" />}
            onClick={() => void pdf(asReport(), true)}
            disabled={pdfBusy}
          >
            {pdfBusy ? "Making the PDF…" : "Preview PDF"}
          </Button>
        </span>
        <span className="hidden md:inline-flex">
          <Button
            icon={<Lock size={16} aria-hidden="true" />}
            onClick={() => setFreezeOpen(true)}
            disabled={!client.data}
          >
            Finalize report
          </Button>
        </span>
      </>
    );
  } else {
    actions = (
      <Button icon={<Lock size={16} aria-hidden="true" />} disabled>
        Finalize report
      </Button>
    );
  }

  const earlier = (
    <EarlierWeeks
      rows={reports.data ?? []}
      current={week}
      name={name}
      onDownload={(r) => void pdf(r)}
    />
  );

  let body: ReactNode;
  if (frozen) {
    body = (
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_18.75rem]">
        <div className="flex min-w-0 flex-col gap-5">
          <FrozenSections report={frozen} />
        </div>
        <aside className="flex flex-col gap-4">{earlier}</aside>
      </div>
    );
  } else if (empty) {
    const lastFrozen = (reports.data ?? []).find((r) => r.status === "frozen");
    const lastData = lastFrozen ? readFrozen(lastFrozen.data) : null;
    body = (
      <div className="flex flex-col gap-4">
        <section className="flex flex-col items-center gap-3 rounded-card border border-line bg-surface px-6 py-12 text-center md:py-16">
          <BlipIdle className="h-auto w-24" />
          <h2 className="text-card">Nothing to report yet this week</h2>
          <p className="max-w-130 text-body-sm text-muted">
            Reply to posts from Community, or log work you did outside 30reach, like DMs or group
            posts. Both count toward this week’s report.
          </p>
          <div className="mt-2 flex flex-wrap justify-center gap-2">
            <Link to={path("/community")} className={buttonClass("primary")}>
              Find posts to reply to
            </Link>
            <Button
              variant="secondary"
              icon={<Plus size={16} aria-hidden="true" />}
              onClick={() => setLogOpen(true)}
            >
              Log work
            </Button>
            <Button
              variant="secondary"
              icon={<Clock size={16} aria-hidden="true" />}
              onClick={() => setTimeFor(null)}
            >
              Add time
            </Button>
          </div>
        </section>
        {lastFrozen && lastData && (
          <section className="flex flex-wrap items-center gap-3 rounded-card border border-line bg-surface px-5 py-4">
            <Link
              to={path(`/community/report/${lastFrozen.week_start}`)}
              className="flex min-h-11 min-w-0 flex-1 flex-col justify-center hover:underline"
            >
              <span className="text-body font-medium">
                Last report · {weekLabel(lastFrozen.week_start)}
              </span>
              <span className="text-small text-muted">
                {finalizedBy(name(lastFrozen.frozen_by), lastFrozen.frozen_at)} ·{" "}
                {lastData.numbers.replies} {lastData.numbers.replies === 1 ? "reply" : "replies"},{" "}
                {lastData.numbers.highlights}{" "}
                {lastData.numbers.highlights === 1 ? "highlight" : "highlights"}
              </span>
            </Link>
            <Button
              variant="secondary"
              icon={<Download size={16} aria-hidden="true" />}
              onClick={() => void pdf(lastData)}
              disabled={pdfBusy}
            >
              Download PDF
            </Button>
          </section>
        )}
      </div>
    );
  } else {
    body = (
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_18.75rem]">
        <div className="flex min-w-0 flex-col gap-5">
          <ReportSection
            n={1}
            title={SECTION.proof}
            heading={`${numbers.replies} ${numbers.replies === 1 ? "reply" : "replies"} across ${numbers.platforms.length} ${numbers.platforms.length === 1 ? "platform" : "platforms"}`}
            badge={
              <span className="rounded-full bg-soft px-2.5 py-1 text-small text-muted-strong">
                Automatic
              </span>
            }
          >
            <ProofOfWork numbers={liveNumbers} />
            <TimeSpent
              numbers={liveNumbers}
              entries={timeEntries}
              name={name}
              canChange={(e) => !!me && (e.created_by === me || e.person === me)}
              onAdd={() => setTimeFor(null)}
              onEdit={(e) => setTimeFor(e)}
              onDelete={(e) =>
                deleteTime.mutate(e.id, {
                  onSuccess: () =>
                    toast.show({
                      title: `Deleted ${formatDuration(e.minutes)} of time.`,
                      pose: "success",
                    }),
                  onError: (err) =>
                    toast.show({
                      title: isFinalizedError(err)
                        ? FINALIZED_TIME
                        : "Couldn’t delete that. Try again.",
                      pose: "error",
                    }),
                })
              }
              showHours={!!draft.showHours}
              onShowHours={(on) => change({ ...draft, showHours: on })}
            />
            {/* 25k (29 Dec): every log of the week, to see, fix or delete. */}
            <section
              aria-labelledby="logged-week"
              className="flex flex-col gap-4 rounded-tile border border-line p-4 md:p-5"
            >
              <header className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <List size={18} aria-hidden="true" className="text-muted" />
                  <h3 id="logged-week" className="text-body font-medium">
                    Logged {week === options[0] ? "this" : "that"} week
                  </h3>
                  <span className="text-body font-medium text-muted">{weekLogItems.length}</span>
                </div>
                {weekLogItems.length > 0 && (
                  <Button
                    variant="secondary"
                    icon={<Plus size={16} aria-hidden="true" />}
                    onClick={() => setLogOpen(true)}
                  >
                    Log work
                  </Button>
                )}
              </header>
              <LoggedList
                logs={weekLogItems}
                me={me}
                finalized={false}
                name={name}
                thisWeek={week === options[0]}
                onLog={() => setLogOpen(true)}
              />
            </section>
          </ReportSection>
          <HighlightsSection
            items={highlights}
            clientId={clientId!}
            draft={draft}
            onDraft={change}
            check={checklist[1]}
          />
          <ThemesSection
            draft={draft}
            onDraft={change}
            canAsk={weekPostIds.length > 0}
            asking={asking}
            askError={askError}
            onAsk={() => void askThemes()}
            check={checklist[2]}
          />
          <OpportunitiesSection
            rising={rising}
            draft={draft}
            onDraft={change}
            savedIdeas={savedIdeas}
            check={checklist[3]}
          />
          <NextWeekSection draft={draft} onDraft={change} check={checklist[4]} />
        </div>
        <aside className="flex flex-col gap-4">
          <div className="hidden xl:block">
            <Checklist items={checklist} />
          </div>
          {earlier}
        </aside>
        {/* Phones (M25b): Preview / Copy / Finalize stay at hand at the bottom. */}
        {/* Above the phone tab bar, like the Idea board's select bar (data-select-bar also hides the Blip button). */}
        <div
          data-select-bar
          role="toolbar"
          aria-label="Report actions"
          className="sticky bottom-24 z-30 flex gap-2 rounded-card border border-line bg-surface p-2 shadow-lg md:hidden"
        >
          <Button
            variant="secondary"
            icon={<Download size={16} aria-hidden="true" />}
            onClick={() => void pdf(asReport(), true)}
            disabled={pdfBusy}
            aria-label="Preview PDF"
          />
          <Button
            variant="secondary"
            icon={<Copy size={16} aria-hidden="true" />}
            onClick={() => setSlackOpen(true)}
            aria-label="Copy for Slack"
          />
          <Button
            icon={<Lock size={16} aria-hidden="true" />}
            onClick={() => setFreezeOpen(true)}
            className="flex-1"
          >
            Finalize report
          </Button>
        </div>
      </div>
    );
  }

  const slackReport = frozen ?? (empty ? null : asReport());

  return (
    <>
      {back}
      <PageHeader
        title={`Week report · ${weekLabel(week)}`}
        crumbs={["Community", "Week report"]}
        titleTrailing={pill}
        subline={weekNav}
        actions={actions}
      />
      {body}
      <LogWorkDialog open={logOpen} onClose={() => setLogOpen(false)} />
      <AddTimeDialog
        open={timeFor !== undefined}
        entry={timeFor}
        defaultDay={week === options[0] ? undefined : dayKey(addDays(parseDay(week)!, 4))}
        onClose={() => setTimeFor(undefined)}
      />
      {slackReport && (
        <SlackDialog
          open={slackOpen}
          onClose={() => setSlackOpen(false)}
          report={slackReport}
          finalized={!!frozen}
        />
      )}
      <ResponsiveDialog
        open={freezeOpen}
        onClose={() => !freeze.isPending && setFreezeOpen(false)}
        title="Finalize this week’s report?"
        description="Saves this week’s report as it is. You can still make next week’s."
        primary={{
          label: freeze.isPending ? "Finalizing…" : "Finalize report",
          icon: <Lock size={16} aria-hidden="true" />,
          onClick: doFreeze,
          disabled: freeze.isPending,
        }}
      >
        {todo.length > 0 && (
          <div className="mt-1 flex flex-col gap-2 rounded-tile bg-soft/50 px-4 py-3">
            <p className="text-small font-medium">Not done yet (you can still finalize):</p>
            <ul className="flex flex-col gap-1 text-small text-muted">
              {todo.map((c) => (
                <li key={c.n}>
                  {c.n} · {c.title}: {c.status}
                </li>
              ))}
            </ul>
          </div>
        )}
      </ResponsiveDialog>
    </>
  );
}
