import { parseAliases, shortNameValue } from "../../lib/names";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, useCallback } from "react";
import { useNavigate } from "react-router";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { ModalPresence } from "../../components/ModalPresence";
import { useAuth } from "../../lib/auth/auth-context";
import { useCurrentUser } from "../../lib/auth/useCurrentUser";
import { clientPath } from "../../lib/client-path";
import { firstNameFrom, initialsFor } from "../../lib/client-rules";
import { plural } from "../../lib/format";
import { createClient, invalidateClient } from "./clients-api";
import { siteHost } from "../../lib/client-rules";
import type { CompetitorDraft } from "./add/add-client-rules";
import type { CompetitorActions } from "./add/ReviewStep";
import { createScannedClient, findCompetitor, isFailure, readAccounts } from "./add/add-client-api";
import {
  competitorRowsForCreate,
  platformRowsForCreate,
  platformsOn,
  welcomeDetail,
} from "./add/add-client-rules";
import {
  clearFlow,
  type FlowState,
  loadFlow,
  saveFlow,
  START,
  START_PULL_KEY,
} from "./add/add-client-state";
import { parseAccount } from "./add/account-input";
import { AddClientShell } from "./add/AddClientShell";
import { FirstPullStep } from "./add/FirstPullStep";
import { ManualStep } from "./add/ManualStep";
import { ReviewStep } from "./add/ReviewStep";
import { ScanningStep } from "./add/ScanningStep";
import { WebsiteStep } from "./add/WebsiteStep";
import type { ManualValues } from "./add/add-client-state";

/** The manual form has no scan or review: Website → Details → First pull (Fatima, 25 Nov). */
const MANUAL_STEPS = ["Website", "Details", "First pull"];

const STEP_NUMBER: Record<FlowState["step"], number> = {
  website: 1,
  scanning: 2,
  manual: 2,
  unreadable: 2,
  review: 3,
  "first-pull": 4,
};

/**
 * Add client (Slice 17d; 15b–15g, M14–M18), full screen at /add-client:
 * 1 Website → 2 Scan (checklist) → 3 Review → 4 First pull → the new client's Overview (15g).
 * "No website?" or a site that can't be read → the manual form (15f / M18). Progress is kept for this tab
 * (sessionStorage), so a reload carries on without paying twice. Close / Esc asks first once anything has
 * started ("Leave Add client? Nothing is saved.").
 */
export function AddClientPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const me = useCurrentUser();
  const [state, setState] = useState<FlowState>(loadFlow);
  const [manualDirty, setManualDirty] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  useEffect(() => saveFlow(state), [state]);
  const update = (patch: Partial<FlowState> | ((s: FlowState) => Partial<FlowState>)) =>
    setState((s) => ({ ...s, ...(typeof patch === "function" ? patch(s) : patch) }));

  const started = state.step !== "website" || manualDirty || !!state.scan;
  // Polish: the manual form's entries survive Back (and a reload).
  const keepManual = useCallback((manual: ManualValues) => setState((s) => ({ ...s, manual })), []);
  /**
   * Back (every step after Website): Scanning / Manual / Review → Website, keeping what was entered and
   * what was already scanned. None once the client exists (First pull): it can't be un-created.
   */
  const back =
    state.step === "scanning" ||
    state.step === "manual" ||
    state.step === "unreadable" ||
    state.step === "review"
      ? () => update({ step: "website" })
      : undefined;
  const manualPath = state.step === "manual" || state.step === "unreadable";
  function leave() {
    clearFlow();
    if (state.created) {
      navigate(clientPath(state.created.slug, "/overview"));
      return;
    }
    // Back to where you came from, if that was inside the app; otherwise "/" (your last client, Pick a
    // client, or "No active clients"). history.length counted pages from before the app, so Close could
    // leave 30reach, or land on an archived client's link that bounced straight back here.
    const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
    if (idx > 0) navigate(-1);
    else navigate("/");
  }
  const close = () => (state.created || !started ? leave() : setLeaving(true));

  // Esc = Close (unless a dialog is open: it closes that instead).
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Escape" || document.querySelector("dialog[open]")) return;
      close();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  async function create() {
    const d = state.draft;
    if (!d) return;
    setCreating(true);
    setCreateError(null);
    try {
      const competitors = competitorRowsForCreate(d, parseAccount);
      const client = await createScannedClient(
        {
          client: {
            name: d.name.trim().slice(0, 80),
            short_name: shortNameValue(d.shortName ?? "", d.name),
            aliases: parseAliases(d.aliases ?? "", d.name, d.shortName ?? ""),
            initials: initialsFor(d.name),
            website: d.website,
            description: d.description.trim() || null,
            industry: d.industry.trim() || null,
            audience: d.audience.trim() || null,
            country: d.country,
            language: d.language,
            brand_color: d.color.trim() ? d.color.trim().toUpperCase() : null,
            logo_path: d.logoPath,
            regulated: d.regulated,
            audience_is_kids: d.audienceIsKids,
            health_months: d.healthMonths,
            content_rules: d.rules.map((r) =>
              r.source === "team"
                ? {
                    ...r,
                    added_by_name: firstNameFrom(me.name, me.email),
                    added_at: new Date().toISOString(),
                  }
                : r,
            ),
          },
          platforms: platformRowsForCreate(d, parseAccount),
          competitors,
        },
        user?.id ?? null,
        state.scanId,
      );
      invalidateClient(queryClient, client.id);
      update({
        step: "first-pull",
        created: { ...client, competitors: competitors.length, platforms: platformsOn(d) },
      });
    } catch {
      setCreateError("Couldn’t create the client. Nothing was saved; please try again.");
    } finally {
      setCreating(false);
    }
  }

  /** Patch one Review competitor row (functional: answers arrive after other edits). */
  const patchRow = (key: string, patch: Partial<CompetitorDraft>, credits = 0) =>
    setState((s) =>
      s.draft
        ? {
            ...s,
            credits: s.credits + credits,
            draft: {
              ...s.draft,
              competitors: s.draft.competitors.map((c) => (c.key === key ? { ...c, ...patch } : c)),
            },
          }
        : s,
    );

  /** Discovery 2.0: a row ticked before its site was read (a lower rival, Big in your space). */
  const competitorActions: CompetitorActions = {
    onRead: (key) => {
      const row = state.draft?.competitors.find((c) => c.key === key);
      if (!row) return;
      patchRow(key, { scanning: true });
      void readAccounts(state.scanId, row.website, row.name).then((r) => {
        if (isFailure(r) || !r.accounts) {
          patchRow(
            key,
            { scanning: false, scanned: true, accounts: [] },
            isFailure(r) ? 0 : r.credits,
          );
          return;
        }
        patchRow(
          key,
          {
            scanning: false,
            scanned: true,
            accounts: r.accounts,
            logoPath: r.logoPath,
            logoUrl: r.logoUrl,
          },
          r.credits,
        );
      });
    },
    onFind: async (query) => {
      const taken = new Set(state.draft?.competitors.map((c) => c.domain) ?? []);
      const host = /\./.test(query) ? siteHost(query) : null;
      if (host && taken.has(host)) return "duplicate";
      const r = host
        ? await readAccounts(state.scanId, `https://${host}`)
        : await findCompetitor(state.scanId, query);
      if (isFailure(r)) return "failed";
      if ("notFound" in r) {
        setState((s) => ({ ...s, credits: s.credits + r.credits }));
        return "not_found";
      }
      const extra = r as { website?: string; about?: string };
      const website = extra.website ?? `https://${host}`;
      const domain = siteHost(website) ?? host ?? "";
      if (taken.has(domain)) {
        setState((s) => ({ ...s, credits: s.credits + r.credits }));
        return "duplicate";
      }
      const row: CompetitorDraft = {
        key: domain,
        name: (r.name || domain.split(".")[0]).slice(0, 60),
        website,
        domain,
        about: extra.about ?? "",
        accounts: r.accounts ?? [],
        ticked: true,
        inputs: {},
        group: "rival",
        why: "Added by you",
        scanned: true,
        logoPath: r.logoPath,
        logoUrl: r.logoUrl,
      };
      setState((s) =>
        s.draft
          ? {
              ...s,
              credits: s.credits + r.credits,
              draft: { ...s.draft, competitors: [...s.draft.competitors, row] },
            }
          : s,
      );
      return "added";
    },
  };

  function openClient(pullNow: boolean) {
    const c = state.created!;
    if (pullNow) {
      try {
        sessionStorage.setItem(START_PULL_KEY(c.id), "1");
      } catch {
        /* blocked: they can press Refresh */
      }
    }
    clearFlow();
    navigate(clientPath(c.slug, "/overview"), {
      state: {
        notice: `${c.name} added`,
        noticeDetail: welcomeDetail(c.competitors, c.platforms, pullNow),
      },
    });
  }

  let body;
  switch (state.step) {
    case "website":
      body = (
        <WebsiteStep
          initial={state.website.replace(/^https?:\/\//, "")}
          initialKnown={state.known ?? ""}
          onScan={(website, known) =>
            // Same site after Back: return to Review with the edits kept, or carry on the scan where it
            // stopped (its paid steps are kept): nothing is paid again. Named competitors changed after
            // the search → look again (the website read is kept).
            state.website === website && state.draft && (state.known ?? "") === known
              ? update({ step: "review" })
              : state.website === website && state.scanId && state.scan
                ? update({
                    step: "scanning",
                    known,
                    ...((state.known ?? "") !== known
                      ? { suggestions: null, big: null, draft: null, unresolved: [] }
                      : {}),
                  })
                : setState({
                    ...START,
                    website,
                    known,
                    step: "scanning",
                    scanId: crypto.randomUUID(),
                  })
          }
          onManual={() => update({ step: "manual", unreadable: null })}
        />
      );
      break;
    case "scanning":
      body = (
        <ScanningStep
          state={state}
          update={update}
          onUnreadable={(u) =>
            update((s) => ({ step: "unreadable", unreadable: u, credits: s.credits + u.credits }))
          }
          onCancelled={() =>
            update({ step: "website", scan: null, suggestions: null, accountsRead: 0 })
          }
          onManual={() => update({ step: "manual", unreadable: null })}
          onBack={back}
        />
      );
      break;
    case "manual":
    case "unreadable":
      body = (
        <ManualStep
          initialWebsite={state.website}
          unreadable={state.step === "unreadable" ? state.unreadable : null}
          onDirty={setManualDirty}
          saved={state.manual}
          onValues={keepManual}
          onBack={back}
          onTryAgain={() =>
            update({
              step: "scanning",
              scan: null,
              suggestions: null,
              accountsRead: 0,
              unreadable: null,
            })
          }
          onSubmit={async (c) => {
            const client = await createClient(c, user?.id ?? null);
            invalidateClient(queryClient, client.id);
            clearFlow();
            navigate(clientPath(client.slug, "/overview"), {
              state: {
                notice: `${client.name} added`,
                noticeDetail: "Next: add competitors, then run the first pull.",
              },
            });
          }}
        />
      );
      break;
    case "review":
      body = state.draft ? (
        <ReviewStep
          draft={state.draft}
          onChange={(draft) => update({ draft })}
          onBack={back!}
          competitorActions={competitorActions}
          onCreate={() => void create()}
          busy={creating}
          error={createError}
          unresolved={state.unresolved ?? []}
        />
      ) : null;
      break;
    case "first-pull":
      body = state.created ? (
        <FirstPullStep
          client={state.created}
          onLater={() => openClient(false)}
          onPullNow={() => openClient(true)}
        />
      ) : null;
      break;
  }

  return (
    <AddClientShell
      step={manualPath ? 2 : STEP_NUMBER[state.step]}
      steps={manualPath ? MANUAL_STEPS : undefined}
      onClose={close}
    >
      {body}
      <ModalPresence open={leaving}>
        <ConfirmDialog
          open={leaving}
          onClose={() => setLeaving(false)}
          title="Leave Add client?"
          description={
            state.credits > 0
              ? `Nothing is saved. ${plural(state.credits, "credit")} already used for scanning show in Usage.`
              : "Nothing is saved."
          }
          confirmLabel="Leave"
          cancelLabel="Keep going"
          onConfirm={() => {
            setLeaving(false);
            leave();
          }}
        />
      </ModalPresence>
    </AddClientShell>
  );
}
