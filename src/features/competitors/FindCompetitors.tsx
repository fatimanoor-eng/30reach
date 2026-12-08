import { useQueryClient } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { useState } from "react";
import { BlipIdle, BlipScanning } from "../../components/blip/BlipPoses";
import { EmptyState } from "../../components/EmptyState";
import { Button } from "../../components/Button";
import { Card } from "../../components/Card";
import { Drawer } from "../../components/Drawer";
import { useToast } from "../../components/toast-context";
import { useSecondsLeft } from "../../components/useSecondsLeft";
import { WaitCountdown } from "../../components/WaitCountdown";
import { formatNumber, plural } from "../../lib/format";
import type { Platform } from "../../lib/platforms";
import { CREDITS_QUERY_KEY, useCredits } from "../../lib/useCredits";
import { MQ_TABLET_UP, useMediaQuery } from "../../lib/useMediaQuery";
import type { Competitor } from "../../lib/useCompetitors";
import { parseAccount } from "../clients/add/account-input";
import {
  isFailure,
  readAccounts,
  scanSite,
  type ScanFailure,
  suggestCompetitors,
} from "../clients/add/add-client-api";
import {
  competitorDefaults,
  competitorErrors,
  competitorRowsForCreate,
  type CompetitorDraft,
  DISCOVERY_COST,
  SCAN_UP_FRONT,
  type Suggestion,
} from "../clients/add/add-client-rules";
import { makeCompetitorActions } from "../clients/add/competitor-actions";
import { CompetitorPicker, UnresolvedNote } from "../clients/add/CompetitorPicker";
import { KnownCompetitorsField } from "../clients/add/KnownCompetitorsField";
import { usePull } from "../pulls/pull-context";
import { addFoundCompetitors, claimUsage, clientProfile } from "./find-competitors-api";
import { type FinderPhase, getFinder, resetFinder, useFinder } from "./finder-store";
import {
  addLabel,
  indexTracked,
  isTracked,
  newSuggestions,
  overLimitNote,
  type SelfBrand,
  siteGivenName,
} from "./find-competitors";

export type FinderClient = {
  id: string;
  name: string;
  short_name?: string | null;
  aliases?: string[] | null;
  website?: string | null;
};

/**
 * Competitors › Find competitors (4 Dec 2026; no Figma frame yet): Add client's competitor discovery, run
 * again for this client whenever the team wants. The cost shows first and nothing is called until "Find
 * competitors" is pressed: the client's site (1 credit), suggest-competitors (≈ 6–11) and the top rivals'
 * home pages (1 each). Only brands the client doesn't track yet are offered, in Add client's list (ticks,
 * Closest rivals / Big in your space, "Add another competitor"). Ticked ones are added as competitors.
 * Drawer from 768 px (600 px wide); a full-screen sheet on phones.
 * Fixes 8 Dec (a live test): with no competitors yet it's the page's own card (`inline`); closing the drawer
 * doesn't stop a run or lose its results (finder-store.ts); Discard clears them.
 */
export function FindCompetitors({
  inline = false,
  open = false,
  onClose = () => {},
  onAddByHand,
  client,
  competitors,
  platforms,
}: {
  /** No competitors yet: shown in the page itself, not a drawer (fix 8 Dec). */
  inline?: boolean;
  open?: boolean;
  onClose?: () => void;
  /** "Add one by hand": the Add competitor panel. */
  onAddByHand: () => void;
  client: FinderClient;
  /** The competitors the client tracks now. */
  competitors: Competitor[];
  /** Platforms the client tracks (account fields); null while loading. */
  platforms: Platform[] | null;
}) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const credits = useCredits();
  const tabletUp = useMediaQuery(MQ_TABLET_UP);
  const pullBusy = usePull().state.kind !== "idle";
  // Fix 8 Dec: the run, its results and the typed names live in the finder store (one per client), not in
  // this drawer: closing it doesn't stop or forget anything.
  const [f, setF] = useFinder(client.id);
  const { known, phase, rows, unresolved, spent, scanId, tried } = f;
  const setKnown = (known: string) => setF({ known });
  const setPhase = (phase: FinderPhase) => setF({ phase });
  const setRows = (next: CompetitorDraft[] | ((rows: CompetitorDraft[]) => CompetitorDraft[])) =>
    setF((s) => ({ rows: typeof next === "function" ? next(s.rows) : next }));
  const setSpent = (next: number | ((n: number) => number)) =>
    setF((s) => ({ spent: typeof next === "function" ? next(s.spent) : next }));
  const setTried = (tried: boolean) => setF({ tried });
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  // The client's own accounts (from the scan), so the client is never suggested as its own rival.
  const self: SelfBrand = f.self ?? {
    name: client.name,
    short_name: client.short_name,
    aliases: client.aliases,
    website: client.website,
  };
  const secondsLeft = useSecondsLeft(phase.kind === "error" ? phase.retryAt : null);

  const host = (client.website ?? "").replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");
  const left =
    credits.status === "ready" ? ` · ${formatNumber(credits.credits.remaining)} left` : "";
  const fieldPlatforms: Platform[] = platforms?.length ? platforms : ["instagram", "tiktok"];

  // Closing only hides the finder: a run carries on, and its results wait here (fix 8 Dec).
  const close = onClose;
  /** Stop: the run stops after the step it's on (its credits are spent), and the finder starts again. */
  const stop = () => setF((s) => ({ run: s.run + 1, phase: { kind: "start" } }));
  /** Discard: the results go (the typed names too); a closed drawer has nothing waiting. */
  const discard = () => {
    resetFinder(client.id);
    setAddError(null);
    if (!inline) onClose();
  };

  function failed(r: ScanFailure, used: number) {
    const note = used ? ` ${plural(used, "credit")} used.` : "";
    if (r.kind === "low_credits")
      return setPhase({
        kind: "error",
        message: `Not enough Firecrawl credits to look for competitors (${r.remaining} left).${note}`,
      });
    if (r.kind === "rate_limited")
      return setPhase({
        kind: "error",
        message: `Firecrawl is busy right now, so Blip couldn’t look for competitors. Try again in a minute.${note}`,
        retryAt: Date.now() + Math.min(60, r.retryAfter) * 1000,
        wait: Math.min(60, r.retryAfter),
      });
    setPhase({
      kind: "error",
      message: `Blip couldn’t look for competitors just now. Try again, or add one by hand.${note}`,
    });
  }

  async function run() {
    if (pullBusy) return;
    const myRun = getFinder(client.id).run + 1;
    /** Stopped (or discarded, or a newer run): this run writes nothing more. */
    const gone = () => getFinder(client.id).run !== myRun;
    const id = crypto.randomUUID();
    setF({ run: myRun, scanId: id, rows: [], unresolved: [], tried: false, spent: 0, self: null });
    setAddError(null);
    let used = 0;
    const of = client.website ? 3 : 2;
    const finish = () => {
      void claimUsage(id, client.id).catch(() => null);
      void queryClient.invalidateQueries({ queryKey: CREDITS_QUERY_KEY });
    };
    try {
      // 1. The client's site (1 credit): what it does, in words the searches use. Unreadable → its row.
      let profile: Parameters<typeof suggestCompetitors>[1] | null = null;
      let me: SelfBrand = {
        name: client.name,
        short_name: client.short_name,
        aliases: client.aliases,
        website: client.website,
      };
      if (client.website) {
        setPhase({ kind: "running", step: 1, of, label: "Reading the website" });
        const scan = await scanSite(client.website, id);
        if (gone()) return finish();
        if (isFailure(scan)) {
          if (scan.kind === "unreadable") used += scan.credits;
          else if (scan.kind !== "failed") {
            finish();
            return failed(scan, used);
          }
        } else {
          used += scan.credits;
          profile = scan;
          me = { ...me, accounts: scan.accounts };
        }
        setSpent(used);
      }
      setF({ self: me });
      profile ??= await clientProfile(client.id);
      if (gone()) return finish();

      // 2. Competitor suggestions (Discovery 2.0), then only the brands not added yet.
      setPhase({ kind: "running", step: of - 1, of, label: "Finding competitors" });
      const found = await suggestCompetitors(id, profile, known);
      if (gone()) return finish();
      if (isFailure(found)) {
        finish();
        return failed(found, used);
      }
      used += found.credits;
      setSpent(used);
      const rivals = newSuggestions(found.suggestions, competitors, me);
      const big = newSuggestions(found.big, competitors, me);
      setF({ unresolved: found.unresolved });
      if (rivals.length === 0 && big.length === 0) {
        finish();
        return setPhase({ kind: "empty" });
      }

      // 3. The top closest rivals' home pages (1 credit each, accounts + logo), two at a time. The rest,
      //    and Big in your space, are read only if someone ticks them.
      setPhase({ kind: "running", step: of, of, label: "Reading their social accounts" });
      const read: Suggestion[] = [...rivals];
      const todo = read.map((x, i) => [x, i] as const).filter(([, i]) => i < SCAN_UP_FRONT);
      for (let k = 0; k < todo.length; k += 2) {
        const batch = todo.slice(k, k + 2);
        const results = await Promise.all(batch.map(([x]) => readAccounts(id, x.website, x.name)));
        if (gone()) return finish();
        batch.forEach(([, i], j) => {
          const r = results[j];
          if (isFailure(r)) read[i] = { ...read[i], accounts: [], unreadable: true };
          else {
            used += r.credits;
            // Fix 8 Dec: the site's own name ("Bloom", not "Forbloom").
            const name = siteGivenName(read[i].name, r.name, read[i].domain);
            read[i] = r.accounts
              ? { ...read[i], name, accounts: r.accounts, logoPath: r.logoPath, logoUrl: r.logoUrl }
              : { ...read[i], name, accounts: [], unreadable: true };
          }
        });
        setSpent(used);
      }
      finish();
      // Their sites can link an account the client already tracks: those go too.
      const drafts = newSuggestions(
        competitorDefaults(newSuggestions(read, competitors, me), big),
        competitors,
        me,
      );
      if (drafts.length === 0) return setPhase({ kind: "empty" });
      setF({ rows: drafts, phase: { kind: "review" } });
    } catch {
      finish();
      if (gone()) return;
      setPhase({
        kind: "error",
        message: `Blip couldn’t look for competitors just now. Try again, or add one by hand.${used ? ` ${plural(used, "credit")} used.` : ""}`,
      });
    }
  }

  const index = indexTracked(competitors, self);
  const actions = makeCompetitorActions({
    scanId,
    rows,
    patchRow: (key, patch, n = 0) => {
      setRows((rs) => rs.map((c) => (c.key === key ? { ...c, ...patch } : c)));
      if (n) setSpent((s) => s + n);
    },
    addRow: (row, n) => {
      setRows((rs) => [...rs, row]);
      setSpent((s) => s + n);
      void claimUsage(scanId, client.id).catch(() => null);
    },
    addCredits: (n) => setSpent((s) => s + n),
    isTracked: (row) => isTracked(row, index),
  });

  const ticked = rows.filter((c) => c.ticked);
  const reading = ticked.some((c) => c.scanning);
  const errors = competitorErrors(rows, parseAccount);
  const over = overLimitNote(competitors.length, ticked.length);

  async function add() {
    setTried(true);
    if (errors.length || ticked.length === 0 || reading || pullBusy) return;
    setAdding(true);
    setAddError(null);
    try {
      const created = competitorRowsForCreate({ competitors: rows }, parseAccount);
      await addFoundCompetitors(client.id, created);
      void claimUsage(scanId, client.id).catch(() => null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["competitors"] }),
        queryClient.invalidateQueries({ queryKey: CREDITS_QUERY_KEY }),
      ]);
      toast.show({
        title: `Added ${plural(created.length, "competitor")}`,
        detail: "Their posts come in with the next Refresh.",
        pose: "success",
      });
      resetFinder(client.id);
      onClose();
    } catch (e) {
      setAddError(
        (e as { code?: string } | null)?.code === "23505"
          ? "One of these is already a competitor. Untick it and try again."
          : "Couldn’t add them. Nothing was saved; please try again.",
      );
    } finally {
      setAdding(false);
    }
  }

  const tryAgain = () => setPhase({ kind: "start" });
  const byHand = onAddByHand;

  let body;
  let footer;
  switch (phase.kind) {
    case "start":
      body = (
        <div className="flex flex-col items-center text-center">
          <BlipIdle className="h-auto w-20 md:w-24" />
          {inline && <h2 className="mt-5 text-heading">Find the competitors to follow</h2>}
          <p className={`${inline ? "mt-2" : "mt-5"} max-w-prose text-body-sm text-muted`}>
            {host
              ? `Blip reads ${host}, searches the web and suggests brands ${client.name} doesn’t track yet.`
              : `Blip searches the web and suggests brands ${client.name} doesn’t track yet.`}{" "}
            You tick the ones to add; nothing is added until you do.
          </p>
          <KnownCompetitorsField
            className="mt-6"
            value={known}
            onChange={setKnown}
            onEnter={() => void run()}
          />
          <p className="mt-4 mono-label text-muted">
            {DISCOVERY_COST}
            {left}
          </p>
          {pullBusy && (
            <p role="status" className="mt-3 text-small text-muted">
              A pull is running. Find competitors when it finishes.
            </p>
          )}
        </div>
      );
      footer = (
        <div className={`flex gap-2 ${inline ? "flex-wrap justify-center" : "justify-end"}`}>
          {inline ? (
            <Button variant="secondary" onClick={byHand}>
              Add by hand
            </Button>
          ) : (
            <Button variant="secondary" onClick={close}>
              Cancel
            </Button>
          )}
          <Button
            icon={<Search size={16} aria-hidden="true" />}
            disabled={pullBusy}
            onClick={() => void run()}
          >
            Find competitors
          </Button>
        </div>
      );
      break;
    case "running":
      body = (
        <div className="flex flex-col items-center py-4 text-center md:py-8">
          <BlipScanning className="h-auto w-24 md:w-28" />
          <h3 className="mt-5 text-heading">Finding competitors…</h3>
          <p className="mt-3 ui-label text-muted" aria-live="polite">
            Step {phase.step} of {phase.of} · <span className="text-ink">{phase.label}</span>
          </p>
          <p className="mt-2 max-w-prose text-small text-muted">
            This usually takes under a minute. Nothing is added until you tick and add.
            {inline
              ? ""
              : " You can close this: it carries on, and Find competitors shows when it’s done."}
          </p>
        </div>
      );
      footer = (
        <div className="flex items-center justify-between gap-4">
          <p className="mono-label text-muted">{plural(spent, "credit")} used so far</p>
          <Button variant="secondary" onClick={stop}>
            Stop
          </Button>
        </div>
      );
      break;
    case "review":
      body = (
        <div className="flex flex-col gap-3">
          <UnresolvedNote names={unresolved} />
          <p className="text-small text-muted">
            {tabletUp ? "New to this client, from their site and web searches. " : ""}
            Tick the ones to track · {ticked.length} selected.
          </p>
          <div>
            <CompetitorPicker
              competitors={rows}
              onChange={setRows}
              platforms={fieldPlatforms}
              tried={tried}
              actions={actions}
            />
          </div>
        </div>
      );
      footer = (
        <div className="flex flex-col gap-2">
          {(addError || (tried && errors.length > 0) || over || pullBusy) && (
            <p
              role={addError || (tried && errors.length) ? "alert" : "status"}
              className={`text-small ${addError || (tried && errors.length) ? "text-spark-text" : "text-muted"}`}
            >
              {addError ??
                (tried && errors.length
                  ? "Fix the fields marked in red first."
                  : pullBusy
                    ? "A pull is running. Add them when it finishes."
                    : over)}
            </p>
          )}
          <div className="flex items-center justify-between gap-3">
            <p className="mono-label text-muted">{plural(spent, "credit")} used</p>
            <div className="flex gap-2">
              {tabletUp && (
                <Button variant="secondary" onClick={discard} disabled={adding}>
                  Discard
                </Button>
              )}
              <Button
                onClick={() => void add()}
                disabled={adding || reading || ticked.length === 0 || pullBusy}
              >
                {adding ? "Adding…" : reading ? "Reading…" : addLabel(ticked.length)}
              </Button>
            </div>
          </div>
        </div>
      );
      break;
    case "empty":
      body = (
        <EmptyState
          pose="idle"
          label="Nothing new"
          title="No new competitors found"
          text={`Blip only found brands ${client.name} already tracks${spent ? ` (${plural(spent, "credit")} used)` : ""}. Try again with a few names you know, or add one by hand.`}
          actions={
            <>
              <Button variant="secondary" onClick={byHand}>
                Add one by hand
              </Button>
              <Button onClick={tryAgain}>Try again</Button>
            </>
          }
        />
      );
      break;
    case "error": {
      const waiting = secondsLeft !== null && secondsLeft > 0;
      body = (
        <div role="alert">
          <EmptyState
            pose="error"
            label="Couldn’t search"
            title="Blip couldn’t look for competitors"
            text={phase.message}
            actions={
              <>
                <Button variant="secondary" onClick={byHand}>
                  Add one by hand
                </Button>
                <Button onClick={tryAgain} disabled={waiting}>
                  {waiting ? (
                    <>
                      Try again in{" "}
                      <WaitCountdown seconds={secondsLeft} total={phase.wait ?? secondsLeft} />
                    </>
                  ) : (
                    "Try again"
                  )}
                </Button>
              </>
            }
          />
        </div>
      );
      break;
    }
  }

  // Fix 8 Dec: no competitors yet → the finder is the Competitors page's own card (start, progress and
  // results in place); with competitors, a drawer.
  if (inline)
    return (
      <Card>
        {/* A readable column (the drawer's width), not the page's: a names field 1,000 px wide is hard to use. */}
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
          {body}
          {footer && (
            <div className={phase.kind === "start" ? "" : "border-t border-line pt-4"}>
              {footer}
            </div>
          )}
        </div>
      </Card>
    );
  return (
    <Drawer open={open} onClose={close} title="Find competitors" wide footer={footer}>
      {body}
    </Drawer>
  );
}
