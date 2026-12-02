import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useMemo, useRef, useState, type ReactNode } from "react";
import { dnaKey, writeDesignDna } from "./dna-api";
import { useNavigate } from "react-router";
import { ModalPresence } from "../../components/ModalPresence";
import { useToast } from "../../components/toast-context";
import { clientPath } from "../../lib/client-path";
import { plural } from "../../lib/format";
import { CREDITS_QUERY_KEY } from "../../lib/useCredits";
import { assetsKey, brandKey, historyKey, runScanStep, scanErrorText } from "./brand-api";
import {
  readsInstagram,
  rescanStepsLeft,
  type ScanNotes,
  type ScanStep,
  scanStepsLeft,
} from "./brand-rules";
import { BrandScanDialog } from "./BrandScanDialog";
import { type ScanApi, ScanContext, type ScanOwner, type ScanState } from "./scan-context";

/**
 * Find the brand (B2, 18b) and Scan again (B3, 18h). Lives in the app shell so a scan keeps going while you move around: the browser
 * calls scan-site one step at a time (site → voice → photos → finish), which makes the checklist live and
 * a reload lose at most one step. "Keep working" hides the card; a toast says when the brand is ready.
 * A step that fails stops the scan where it is; Try again carries on from that step.
 * Scan again runs the same steps, but its results wait on the Brand page for Keep / Use new (18h).
 */
export function BrandScanProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const [state, setState] = useState<ScanState>({ kind: "idle" });
  const driving = useRef(false);
  const cardOpen = useRef(false);
  const failedAt = useRef<{ owner: ScanOwner; steps: ScanStep[] } | null>(null);

  const refresh = useCallback(
    (clientId: string) => {
      void queryClient.invalidateQueries({ queryKey: brandKey(clientId) });
      void queryClient.invalidateQueries({ queryKey: assetsKey(clientId) });
      void queryClient.invalidateQueries({ queryKey: historyKey(clientId) });
    },
    [queryClient],
  );

  const showCard = useCallback(() => {
    cardOpen.current = true;
    setState((s) => (s.kind === "idle" ? s : { ...s, cardOpen: true }));
  }, []);

  const drive = useCallback(
    async (owner: ScanOwner, steps: ScanStep[], notes?: ScanNotes | null) => {
      if (driving.current) return;
      driving.current = true;
      failedAt.current = null;
      let progress = {
        steps: notes?.steps ?? {},
        found: notes?.found ?? {},
        credits: notes?.credits ?? 0,
      };
      let changes = 0;
      const site = owner.website ?? "their website";
      const set = (current: ScanStep | null, kind: "running" | "failed", error: string | null) =>
        setState({ kind, owner, current, ...progress, cardOpen: cardOpen.current, error });
      try {
        for (let i = 0; i < steps.length; i++) {
          const step = steps[i];
          set(step, "running", null);
          const r = await runScanStep(owner.id, step, owner.again, owner.photos);
          refresh(owner.id);
          if (r.kind === "unreadable") {
            // The site didn't answer: the brand is back to 18a (Find the brand / a starter look).
            cardOpen.current = false;
            setState({ kind: "idle" });
            toast.show({
              title: "Couldn’t read their website",
              detail: owner.again
                ? `Blip couldn’t read ${site}. The brand stays as it was.`
                : scanErrorText(r, site),
              pose: "error",
            });
            return;
          }
          if (r.kind !== "ok") {
            failedAt.current = { owner, steps: steps.slice(i) };
            set(step, "failed", scanErrorText(r, site));
            if (!cardOpen.current)
              toast.show({
                title: owner.again ? "Scan again stopped" : "Finding the brand stopped",
                detail: scanErrorText(r, site),
                pose: "error",
                action: { label: "See why", onClick: showCard },
              });
            return;
          }
          progress = {
            steps: { ...progress.steps, ...r.steps },
            found: { ...progress.found, ...r.found },
            credits: progress.credits + r.credits,
          };
          if (step === "finish") changes = r.changes ?? 0;
        }
        const wasOpen = cardOpen.current;
        cardOpen.current = false;
        setState({ kind: "idle" });
        // Design DNA (2 Dec, item 6): written after every scan, in the background (free). A failure only
        // leaves "Write Design DNA" on the Brand page.
        void writeDesignDna(owner.id)
          .then((dna) => queryClient.setQueryData(dnaKey(owner.id), dna))
          .catch(() => {});
        void queryClient.invalidateQueries({ queryKey: CREDITS_QUERY_KEY });
        const open = () => navigate(clientPath(owner.slug, "/brand"));
        if (owner.again) {
          // 18h opens on the Brand page when changes are waiting: no toast if you're watching.
          if (changes && wasOpen) return;
          toast.show(
            changes
              ? {
                  title: `${owner.shortName}’s brand changed a little`,
                  detail: `${plural(changes, "change")} to check · ${plural(progress.credits, "credit")} used`,
                  pose: "idle",
                  action: wasOpen ? undefined : { label: "See what changed", onClick: open },
                }
              : {
                  title: "Nothing’s changed",
                  detail: `The brand matches the new scan · ${plural(progress.credits, "credit")} used`,
                  pose: "success",
                },
          );
          return;
        }
        toast.show({
          title: `Blip found ${owner.shortName}’s brand 🎉`,
          detail: `Check each part · ${plural(progress.credits, "credit")} used`,
          pose: "success",
          celebrate: true,
          action: wasOpen
            ? undefined
            : {
                label: "Check it",
                onClick: () => navigate(clientPath(owner.slug, "/brand")),
              },
        });
      } finally {
        driving.current = false;
      }
    },
    [navigate, queryClient, refresh, showCard, toast],
  );

  const api = useMemo<ScanApi>(
    () => ({
      state,
      start: (owner, notes) => {
        cardOpen.current = true;
        void drive(
          owner,
          scanStepsLeft(notes, readsInstagram(owner.instagram, owner.photos)),
          notes,
        );
      },
      startAgain: (owner, pending) => {
        cardOpen.current = true;
        const again = { ...owner, again: true };
        // "same" (the voice didn't need rewriting) counts as done on the checklist.
        const steps = Object.fromEntries(
          Object.entries(pending?.steps ?? {}).map(([k, v]) => [k, v === "same" ? "done" : v]),
        ) as ScanNotes["steps"];
        void drive(again, rescanStepsLeft(pending, readsInstagram(owner.instagram, owner.photos)), {
          steps,
          credits: pending?.credits ?? 0,
        });
      },
      retry: () => {
        const at = failedAt.current;
        if (!at || state.kind === "idle") return;
        cardOpen.current = true;
        void drive(at.owner, at.steps, state);
      },
      hideCard: () => {
        cardOpen.current = false;
        setState((s) => (s.kind === "idle" ? s : { ...s, cardOpen: false }));
      },
      showCard,
      dismiss: () => {
        failedAt.current = null;
        cardOpen.current = false;
        setState({ kind: "idle" });
      },
    }),
    [drive, showCard, state],
  );

  return (
    <ScanContext value={api}>
      {children}
      <ModalPresence open={state.kind !== "idle" && state.cardOpen}>
        <BrandScanDialog />
      </ModalPresence>
    </ScanContext>
  );
}
