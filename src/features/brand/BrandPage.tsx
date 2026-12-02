import { ChevronRight } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useCompetitors } from "../../lib/useCompetitors";
import { useClientPath } from "../../lib/useClient";
import { usePullPosts, useSavedPulls } from "../overview/useOverviewData";
import { LookError, useMakeLook, usePullLook } from "./look-api";
import { statsOutOfDate } from "./look-rules";
import { type LookState, NextToCompetitors, SeeTheirPosts } from "./NextToCompetitors";
import { PageHeader } from "../../app/PageHeader";
import { Card } from "../../components/Card";
import { Drawer } from "../../components/Drawer";
import { LoadError } from "../../components/LoadError";
import { ModalPresence } from "../../components/ModalPresence";
import { SkeletonCard } from "../../components/Skeleton";
import { useToast } from "../../components/toast-context";
import { formatShortDate, plural } from "../../lib/format";
import { useClient } from "../../lib/useClient";
import { MQ_TABLET_UP, useMediaQuery } from "../../lib/useMediaQuery";
import { useClientDetails, useLogoUrl, usePlatformRows } from "../clients/clients-api";
import {
  type SaveBrandInput,
  type ScanStepResult,
  scanErrorText,
  useAssetUrls,
  useBrand,
  useBrandAssets,
  useApplyChanges,
  useDiscardRescan,
  useRetryPhotos,
  useSaveBrand,
} from "./brand-api";
import {
  askToConfirm,
  type Brand,
  type BrandFonts,
  type BrandPart,
  changesWaiting,
  hasVoice,
  listWords,
  readsInstagram,
  rescanStopped,
  scanCostLabel,
  isSetUp,
  openProblems,
  partsToConfirm,
  pillarsSummary,
  scanFoundLine,
  type Voice,
  voiceSummary,
} from "./brand-rules";
import { CheckActions, ConfirmBar, ProblemsBar, RescanBar, ScanStatus } from "./BrandCheck";
import { BrandHistoryDrawer } from "./BrandHistoryDrawer";
import { WhatChangedDialog } from "./WhatChangedDialog";
import { Button } from "../../components/Button";
import { ResponsiveDialog } from "../../components/ResponsiveDialog";
import { scanningHere, useBrandScan } from "./scan-context";
import { EditPillarsDrawer, EditRulesDrawer, EditVoiceDrawer } from "./BrandEditors";
import { BrandHero } from "./BrandHero";
import { TheirWebsite } from "./TheirWebsite";
import { BrandInAction } from "./BrandInAction";
import { AssetsBody, PillarsBody, RulesBody, UploadPhotos, VoiceBody } from "./BrandSections";
import { BrandSetup } from "./BrandSetup";
import { EditLookDrawer } from "./EditLookDrawer";
import { starterLook } from "./starter-looks";
import { StarterLookPicker } from "./StarterLookPicker";
import { PhotoChoice } from "./PhotoChoice";
import { defaultPhotos, type PhotoSource } from "./brand-rules";
import { DesignDnaBody } from "./DesignDnaBody";
import { useDesignDna, useWriteDesignDna } from "./dna-api";

type Editor = "look" | "voice" | "pillars" | "rules" | "rules-new" | null;
type Section = "competitors" | "pillars" | "voice" | "assets" | "rules" | "dna" | null;

/**
 * Brand (B1 + B2; Figma 18a–18g, M26). Not set up → two ways in (18a): Find the brand (the scan, 18b) or a
 * starter look (18f). Set up → the brand page: hero in the client's colours and fonts, Voice, Photos &
 * assets, Rules, then Content pillars and Next to competitors (2 Dec order: what depends on a pull or on
 * their posts comes last, explained when there's none), and "Brand in action" beside them (sticky). After a scan, a dark bar asks
 * the team to confirm each part (18d: Fix / Looks right on each card) and a calm bar says what's missing
 * (18g), with each fix where it belongs. Phones (M26): the hero, then rows that open full-screen pages.
 * "Next to competitors" (B4), Scan again (B3) and Make a post (Studio) arrive with their slices.
 */
export function BrandPage() {
  const client = useClient();
  const clientId = client.data?.id;
  const details = useClientDetails(clientId);
  const platforms = usePlatformRows(clientId);
  const brand = useBrand(clientId);
  const assets = useBrandAssets(clientId);
  // Design DNA (2 Dec, item 6): read on its own; written free by scan-site.
  const dna = useDesignDna(clientId);
  const writeDna = useWriteDesignDna(clientId);
  const save = useSaveBrand(clientId);
  const toast = useToast();
  const tabletUp = useMediaQuery(MQ_TABLET_UP);
  const [picker, setPicker] = useState(false);
  const [pickError, setPickError] = useState<string | null>(null);
  const [editor, setEditor] = useState<Editor>(null);
  const [section, setSection] = useState<Section>(null);
  const scan = useBrandScan();
  const retryPhotos = useRetryPhotos(clientId);
  const [photosError, setPhotosError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<BrandPart | "all" | null>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  // B3: Scan again (confirm first), 18h, and the history.
  const applyChanges = useApplyChanges(clientId);
  const discardRescan = useDiscardRescan(clientId);
  const [askAgain, setAskAgain] = useState(false);
  const [reviewClosedFor, setReviewClosedFor] = useState<string | null>(null);
  const [applyError, setApplyError] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  // B5: photos from the website, Instagram or both (null = the default for this client).
  const [photoPick, setPhotoPick] = useState<PhotoSource[] | null>(null);
  // B4: Next to competitors + pillar stats, from the latest real pull (made once per pull).
  const path = useClientPath();
  const pulls = useSavedPulls();
  const latestPull = pulls.data?.latest ?? null;
  const pullPosts = usePullPosts(latestPull?.id);
  const competitors = useCompetitors();
  const look = usePullLook(latestPull?.id);
  const makeLook = useMakeLook(latestPull?.id);
  const tried = useRef(new Set<string>());

  const logos = (assets.data ?? []).filter((a) => a.kind === "logo");
  const photos = (assets.data ?? []).filter((a) => a.kind === "photo");
  const screenshot = (assets.data ?? []).find((a) => a.kind === "screenshot");
  const logoUrls = useAssetUrls(logos);
  const clientLogo = useLogoUrl(client.data?.logo_path);
  const logoUrl = (logos[0] && logoUrls.data?.get(logos[0].path)) || clientLogo.data || null;

  const name = client.data?.name ?? "";
  const shortName = client.data?.short_name?.trim() || name;
  const instagram =
    platforms.data?.find((p) => p.platform === "instagram" && p.state === "on")?.account_handle ??
    null;
  const failed = client.isError || brand.isError || details.isError;
  const loading = !failed && (!clientId || brand.isPending || details.isPending);
  const b = brand.data;

  const lookInput = (only?: ("style" | "note" | "pillars")[]) =>
    clientId && latestPull && b && pullPosts.data && competitors.data
      ? {
          clientId,
          pullId: latestPull.id,
          posts: pullPosts.data,
          competitors: competitors.data,
          brand: b,
          photos,
          ...(only?.length ? { only } : {}),
        }
      : null;
  // The first time the page opens on a pull that hasn't been compared yet (not in the background).
  const canMake =
    isSetUp(b) &&
    !!latestPull &&
    look.data === null &&
    !!pullPosts.data &&
    !!competitors.data &&
    !!assets.data &&
    !makeLook.isPending;
  useEffect(() => {
    if (!canMake || !latestPull || tried.current.has(latestPull.id)) return;
    const input = lookInput();
    if (!input) return;
    tried.current.add(latestPull.id);
    makeLook.mutate(input);
    // lookInput reads the same data canMake checks
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canMake, latestPull?.id]);
  const lookState: LookState = !latestPull
    ? pulls.isPending
      ? { kind: "making" }
      : { kind: "no_pull" }
    : look.data
      ? { kind: "ready", look: look.data }
      : makeLook.isError
        ? {
            kind: "failed",
            message:
              makeLook.error instanceof LookError && makeLook.error.code === "rate_limited"
                ? "Groq asked Blip to slow down. Try again in a minute."
                : "Blip couldn’t compare the looks right now.",
          }
        : { kind: "making" };
  const redoLook = (only?: ("style" | "note" | "pillars")[]) => {
    const input = lookInput(only ?? (look.data?.missing.length ? look.data.missing : undefined));
    if (input) makeLook.mutate(input);
  };
  const lookStale = !!look.data && !!b && statsOutOfDate(look.data, b.pillars);

  if (failed)
    return (
      <>
        <PageHeader title="Brand" />
        <LoadError
          title="Couldn’t load the brand"
          onRetry={() => {
            void brand.refetch();
            void details.refetch();
          }}
        />
      </>
    );

  if (loading)
    return (
      <>
        <PageHeader title="Brand" />
        <div aria-busy="true" aria-label="Loading the brand" className="flex flex-col gap-4">
          <SkeletonCard className="h-64" />
          <SkeletonCard className="h-48" />
        </div>
      </>
    );

  const d = details.data!;
  // A scan running or stopped part way (read before the isSetUp guard narrows `b`).
  const scanning = b?.status === "scanning" ? b : null;
  const setUp = isSetUp(b);
  const photoSources = photoPick ?? defaultPhotos(instagram);
  const owner = {
    id: clientId!,
    slug: client.data!.slug,
    shortName,
    website: d.website,
    instagram,
    photos: photoSources,
  };
  /** A stopped scan carries on with the photo choice it started with. */
  const ownerFor = (saved?: PhotoSource[]) => (saved ? { ...owner, photos: saved } : owner);
  const scanHere = scanningHere(scan.state, clientId);
  const problems = setUp ? openProblems(b, { photos: photos.length, logos: logos.length }) : [];
  const photosProblem = setUp ? b.scan?.problems?.find((p) => p.part === "photos") : undefined;
  const canRetryPhotos =
    !!instagram && !!photosProblem && photosProblem.reason !== "no_handle" && !photos.length;
  const toConfirm = setUp && b.source === "scan" ? partsToConfirm(b) : [];
  const waiting = setUp ? changesWaiting(b) : [];
  const waitingKey = setUp ? (b.pending?.finished_at ?? null) : null;
  const reviewOpen = waiting.length > 0 && reviewClosedFor !== waitingKey;
  const stoppedAgain = setUp && rescanStopped(b) && !scanHere;
  const site = d.website?.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "") ?? "their website";

  function scanAgain() {
    if (!setUp) return;
    if (waiting.length) return setReviewClosedFor(null);
    if (rescanStopped(b)) return scan.startAgain(ownerFor(b.pending?.sources?.photos), b.pending);
    setAskAgain(true);
  }

  function applyPicked(use: string[]) {
    setApplyError(null);
    applyChanges.mutate(use, {
      onSuccess: (r) =>
        toast.show({
          title: r.applied.length ? "Brand updated" : "Kept the brand as it was",
          detail: r.applied.length
            ? `Used the new ${listWords(r.applied)}`
            : "Nothing from the new scan was used",
          pose: "success",
        }),
      onError: () => setApplyError("Couldn’t apply the changes. Please try again."),
    });
  }
  const photosNote = problems.find((p) => p.part === "photos")
    ? {
        text: problems.find((p) => p.part === "photos")!.note ?? "No photos yet.",
        onRetry: canRetryPhotos ? tryPhotosAgain : undefined,
        retrying: retryPhotos.isPending,
        error: photosError,
      }
    : undefined;

  /** The part as it is now, to confirm it unchanged ("Looks right"). */
  const asFound = (brand: Brand, part: BrandPart): SaveBrandInput =>
    part === "look"
      ? { part, value: { palette: brand.palette, fonts: brand.fonts as BrandFonts } }
      : part === "voice"
        ? { part, value: brand.voice as Voice }
        : part === "pillars"
          ? { part, value: brand.pillars }
          : { part: "rules" };

  async function confirm(parts: BrandPart[], key: BrandPart | "all") {
    if (!b) return;
    setConfirming(key);
    setConfirmError(null);
    const skipped: string[] = [];
    try {
      for (const part of parts) {
        if (part === "voice" && !hasVoice(b)) {
          skipped.push("Voice");
          continue;
        }
        await save.mutateAsync(asFound(b, part));
      }
      if (skipped.length) setConfirmError("Write the voice first, then confirm it.");
    } catch {
      setConfirmError("Couldn’t confirm. Please try again.");
    } finally {
      setConfirming(null);
    }
  }

  function tryPhotosAgain() {
    setPhotosError(null);
    retryPhotos.mutate(undefined, {
      onSuccess: (r) =>
        toast.show({
          title: r.found.photos ? "Photos added" : "Still no photos",
          detail: r.found.photos
            ? `${plural(r.found.photos, "photo")} from Instagram`
            : "Upload their own images instead",
          pose: r.found.photos ? "success" : "idle",
        }),
      onError: (r) =>
        setPhotosError(scanErrorText(r as unknown as ScanStepResult, d.website ?? "their website")),
    });
  }

  const checkAction = (part: BrandPart, onFix: () => void, fallback: ReactNode) =>
    askToConfirm(b, part) ? (
      <CheckActions
        onFix={onFix}
        onConfirm={() => void confirm([part], part)}
        busy={confirming === part || confirming === "all"}
        canConfirm={part !== "voice" || hasVoice(b)}
      />
    ) : (
      fallback
    );

  const pickLook = (lookId: Parameters<typeof starterLook>[0]) => {
    const look = starterLook(lookId);
    if (!look) return;
    setPickError(null);
    save.mutate(
      { part: "look", value: { palette: look.palette, fonts: look.fonts }, starter: look.id },
      {
        onSuccess: () => {
          setPicker(false);
          toast.show({
            title: `${look.name} look saved`,
            detail: "Customise colours and fonts any time",
            pose: "success",
          });
        },
        onError: () => setPickError("Couldn’t save the look. Please try again."),
      },
    );
  };

  return (
    <>
      <PageHeader
        title="Brand"
        description={
          setUp
            ? sourceLine(b)
            : "Studio and Blip use the brand for every post. Pick how to start; you can change it any time."
        }
        actions={
          setUp ? (
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={() => setHistoryOpen(true)}>
                History
              </Button>
              <Button
                variant="secondary"
                onClick={scanAgain}
                disabled={!d.website || scanHere}
                title={d.website ? undefined : "Add their website in Client settings first"}
              >
                {scanHere ? "Scanning…" : "Scan again"}
              </Button>
            </div>
          ) : undefined
        }
      />

      {!setUp && scanning ? (
        <ScanStatus
          running={scanHere}
          name={shortName}
          onShow={scan.showCard}
          onContinue={() => scan.start(ownerFor(scanning.scan?.sources?.photos), scanning.scan)}
          onStartOver={() => setPicker(true)}
        />
      ) : !setUp ? (
        <BrandSetup
          name={shortName}
          website={d.website}
          instagram={instagram}
          brandName={shortName}
          logoUrl={logoUrl}
          onSeeLooks={() => setPicker(true)}
          onFind={() => scan.start(owner)}
          finding={scanHere}
          photos={photoSources}
          onPhotosChange={setPhotoPick}
        />
      ) : (
        <div className="flex flex-col gap-4 md:gap-6">
          {(stoppedAgain || (waiting.length > 0 && !reviewOpen)) && (
            <RescanBar
              waiting={stoppedAgain ? null : waiting.length}
              onReview={() => setReviewClosedFor(null)}
              onCarryOn={() => scan.startAgain(ownerFor(b.pending?.sources?.photos), b.pending)}
              onDiscard={() => discardRescan.mutate()}
              busy={discardRescan.isPending}
            />
          )}
          {toConfirm.length > 0 && (
            <ConfirmBar
              confirmed={{
                look: !!b.confirmed.look,
                voice: !!b.confirmed.voice,
                pillars: !!b.confirmed.pillars,
                rules: !!b.confirmed.rules,
              }}
              onConfirmAll={() => void confirm(toConfirm, "all")}
              busy={confirming !== null}
              error={confirmError}
            />
          )}
          {problems.length > 0 && (
            <ProblemsBar
              problems={problems}
              onRetryPhotos={canRetryPhotos ? tryPhotosAgain : undefined}
              retrying={retryPhotos.isPending}
              error={photosError}
            />
          )}
          <BrandHero
            brand={b}
            name={name}
            description={d.description}
            logoUrl={logoUrl}
            onEditLook={() => setEditor("look")}
            confirm={
              askToConfirm(b, "look")
                ? {
                    onConfirm: () => void confirm(["look"], "look"),
                    busy: confirming === "look" || confirming === "all",
                  }
                : undefined
            }
          />
          {screenshot && <TheirWebsite shot={screenshot} website={d.website} />}

          {tabletUp ? (
            <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:gap-6">
              <div className="flex min-w-0 flex-1 flex-col gap-4">
                {/* 2 Dec: what the brand IS first (Voice, Photos & assets, Rules); what depends on a pull
                    or on their posts (Content pillars, Next to competitors) at the end. */}
                <Card
                  title="Voice"
                  action={checkAction(
                    "voice",
                    () => setEditor("voice"),
                    <EditLink onClick={() => setEditor("voice")} />,
                  )}
                >
                  <Lead>
                    {b.source === "scan"
                      ? "Written by Blip from their site and posts."
                      : "How they sound. Blip writes posts in this voice."}
                  </Lead>
                  <VoiceBody brand={b} onEdit={() => setEditor("voice")} />
                </Card>
                <Card
                  title="Photos & assets"
                  action={<UploadPhotos clientId={clientId!} count={photos.length} />}
                >
                  <Lead>Their own images. Studio uses these first.</Lead>
                  <AssetsBody
                    clientId={clientId!}
                    photos={photos}
                    logoCount={logos.length}
                    problem={photosNote}
                  />
                </Card>
                <Card
                  title="Rules"
                  action={checkAction(
                    "rules",
                    () => setEditor("rules"),
                    <button
                      type="button"
                      onClick={() => setEditor("rules-new")}
                      className="inline-flex min-h-11 items-center text-body-sm font-medium hover:underline md:min-h-8"
                    >
                      Add rule
                    </button>,
                  )}
                >
                  <Lead>Posts never say these. Health checks use them too.</Lead>
                  <RulesBody
                    rules={d.content_rules}
                    website={d.website}
                    onAdd={() => setEditor("rules-new")}
                  />
                </Card>
                <Card
                  title="Design DNA"
                  action={
                    dna.data ? (
                      <button
                        type="button"
                        onClick={() => writeDna.mutate()}
                        disabled={writeDna.isPending}
                        className="inline-flex min-h-11 items-center text-body-sm font-medium hover:underline disabled:opacity-40 md:min-h-8"
                      >
                        {writeDna.isPending ? "Writing…" : "Write again"}
                      </button>
                    ) : undefined
                  }
                >
                  <Lead>The design rules Studio follows, read from their homepage.</Lead>
                  <DesignDnaBody
                    dna={dna.data}
                    brand={b}
                    onWrite={() => writeDna.mutate()}
                    writing={writeDna.isPending}
                    error={writeDna.error}
                  />
                </Card>
                <Card
                  title="Content pillars"
                  action={checkAction(
                    "pillars",
                    () => setEditor("pillars"),
                    <EditLink onClick={() => setEditor("pillars")} />,
                  )}
                >
                  <Lead>
                    {look.data?.pillars.length && !lookStale
                      ? `What ${shortName} talks about, and what works for competitors in each.`
                      : "What they talk about. Studio suggests posts for each."}
                  </Lead>
                  <PillarsBody
                    brand={b}
                    onEdit={() => setEditor("pillars")}
                    stats={look.data?.pillars}
                    stale={lookStale}
                    onUpdate={() => redoLook(["pillars"])}
                    updating={makeLook.isPending}
                    noPosts={!instagram}
                  />
                </Card>
                <Card
                  title="Next to competitors"
                  action={
                    lookState.kind === "no_pull" ? undefined : (
                      <SeeTheirPosts to={path("/instagram")} />
                    )
                  }
                >
                  {lookState.kind !== "no_pull" && (
                    <Lead>
                      How everyone in {shortName}’s space looks, from their top posts this month.
                    </Lead>
                  )}
                  <NextToCompetitors
                    state={lookState}
                    brand={b}
                    shortName={shortName}
                    clientLogoUrl={logoUrl}
                    competitors={competitors.data ?? []}
                    onRetry={() => redoLook()}
                  />
                </Card>
              </div>
              <aside
                aria-label="Brand in action"
                className="xl:sticky xl:top-6 xl:w-90 xl:shrink-0"
              >
                <BrandInAction brand={b} brandName={shortName} logoUrl={logoUrl} />
              </aside>
            </div>
          ) : (
            <>
              <ul className="flex flex-col gap-3">
                <SectionRow
                  title="Voice"
                  text={voiceSummary(b.voice)}
                  onOpen={() => setSection("voice")}
                />
                <SectionRow
                  title="Photos & assets"
                  text={`${plural(photos.length, "photo")} · ${plural(logos.length, "logo")}`}
                  onOpen={() => setSection("assets")}
                />
                <SectionRow
                  title="Rules"
                  text={
                    d.content_rules.length ? plural(d.content_rules.length, "rule") : "None yet"
                  }
                  onOpen={() => setSection("rules")}
                />
                <SectionRow
                  title="Design DNA"
                  text={dna.data?.summary ?? "Not written yet"}
                  onOpen={() => setSection("dna")}
                />
                <SectionRow
                  title="Content pillars"
                  text={pillarsSummary(b.pillars)}
                  onOpen={() => setSection("pillars")}
                />
                <SectionRow
                  title="Next to competitors"
                  text={
                    lookState.kind === "ready"
                      ? (lookState.look.note ?? "How everyone in their space looks")
                      : lookState.kind === "no_pull"
                        ? "After the first Refresh"
                        : lookState.kind === "making"
                          ? "Blip’s looking at their top posts…"
                          : "Couldn’t compare right now"
                  }
                  onOpen={() => setSection("competitors")}
                />
              </ul>
              <BrandInAction brand={b} brandName={shortName} logoUrl={logoUrl} compact />
            </>
          )}
        </div>
      )}

      {setUp && (
        <>
          <ResponsiveDialog
            open={askAgain}
            onClose={() => setAskAgain(false)}
            title={`Scan ${site} again?`}
            description={`Blip reads the website${readsInstagram(instagram, photoSources) ? " and Instagram" : ""} again (${scanCostLabel(readsInstagram(instagram, photoSources))}). Nothing changes until you pick what to use.`}
            primary={{
              label: "Scan again",
              onClick: () => {
                setAskAgain(false);
                scan.startAgain(owner);
              },
            }}
          >
            <PhotoChoice value={photoSources} onChange={setPhotoPick} instagram={instagram} />
          </ResponsiveDialog>
          <ModalPresence open={reviewOpen}>
            {b.pending && (
              <WhatChangedDialog
                key={waitingKey ?? ""}
                open={reviewOpen}
                onClose={() => setReviewClosedFor(waitingKey)}
                pending={b.pending}
                shortName={shortName}
                onApply={applyPicked}
                busy={applyChanges.isPending}
                error={applyError}
              />
            )}
          </ModalPresence>
          <ModalPresence open={historyOpen}>
            <BrandHistoryDrawer
              open={historyOpen}
              onClose={() => setHistoryOpen(false)}
              clientId={clientId!}
            />
          </ModalPresence>
        </>
      )}

      <ModalPresence open={picker}>
        <StarterLookPicker
          open={picker}
          onClose={() => !save.isPending && setPicker(false)}
          onUse={(look) => pickLook(look.id)}
          brandName={shortName}
          logoUrl={logoUrl}
          busy={save.isPending}
          error={pickError}
        />
      </ModalPresence>

      {/* Phone section pages (M26): the same content as the desktop cards, full screen. */}
      {setUp && (
        <ModalPresence open={section !== null}>
          <SectionPage
            section={section}
            onClose={() => setSection(null)}
            action={
              section === "competitors" ? (
                <SeeTheirPosts to={path("/instagram")} />
              ) : section === "dna" ? (
                dna.data ? (
                  <button
                    type="button"
                    onClick={() => writeDna.mutate()}
                    disabled={writeDna.isPending}
                    className="inline-flex min-h-11 w-full items-center justify-center rounded-control border border-line bg-surface px-4 text-body-sm font-medium disabled:opacity-40"
                  >
                    {writeDna.isPending ? "Writing…" : "Write again"}
                  </button>
                ) : null
              ) : section === "assets" ? (
                <UploadPhotos clientId={clientId!} count={photos.length} variant="button" />
              ) : section && askToConfirm(b, section) ? (
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setEditor(section)}
                    className="inline-flex min-h-11 flex-1 items-center justify-center rounded-control border border-line bg-surface px-4 text-body-sm font-medium"
                  >
                    Fix
                  </button>
                  <button
                    type="button"
                    disabled={confirming !== null || (section === "voice" && !hasVoice(b))}
                    onClick={() => void confirm([section], section)}
                    className="inline-flex min-h-11 flex-1 items-center justify-center rounded-control bg-ink px-4 text-body-sm font-medium text-white disabled:opacity-40"
                  >
                    {confirming === section ? "Saving…" : "Looks right"}
                  </button>
                </div>
              ) : section ? (
                <button
                  type="button"
                  onClick={() => setEditor(section === "rules" ? "rules-new" : section)}
                  className="inline-flex min-h-11 w-full items-center justify-center rounded-control bg-ink px-4 text-body-sm font-medium text-white"
                >
                  {section === "rules" ? "Add rule" : "Edit"}
                </button>
              ) : null
            }
          >
            {section === "competitors" && (
              <NextToCompetitors
                state={lookState}
                brand={b}
                shortName={shortName}
                clientLogoUrl={logoUrl}
                competitors={competitors.data ?? []}
                onRetry={() => redoLook()}
                compact
              />
            )}
            {section === "pillars" && (
              <PillarsBody
                brand={b}
                onEdit={() => setEditor("pillars")}
                stats={look.data?.pillars}
                stale={lookStale}
                onUpdate={() => redoLook(["pillars"])}
                updating={makeLook.isPending}
                noPosts={!instagram}
              />
            )}
            {section === "voice" && <VoiceBody brand={b} onEdit={() => setEditor("voice")} />}
            {section === "assets" && (
              <AssetsBody
                clientId={clientId!}
                photos={photos}
                logoCount={logos.length}
                problem={photosNote}
              />
            )}
            {section === "rules" && (
              <RulesBody
                rules={d.content_rules}
                website={d.website}
                onAdd={() => setEditor("rules-new")}
              />
            )}
            {section === "dna" && (
              <DesignDnaBody
                dna={dna.data}
                brand={b}
                onWrite={() => writeDna.mutate()}
                writing={writeDna.isPending}
                error={writeDna.error}
              />
            )}
          </SectionPage>
        </ModalPresence>
      )}

      <ModalPresence open={editor === "look"}>
        <EditLookDrawer
          open={editor === "look"}
          onClose={() => setEditor(null)}
          clientId={clientId!}
          brand={b ?? null}
          logos={logos}
        />
      </ModalPresence>
      <ModalPresence open={editor === "voice"}>
        <EditVoiceDrawer
          open={editor === "voice"}
          onClose={() => setEditor(null)}
          clientId={clientId!}
          brand={b ?? null}
        />
      </ModalPresence>
      <ModalPresence open={editor === "pillars"}>
        <EditPillarsDrawer
          open={editor === "pillars"}
          onClose={() => setEditor(null)}
          clientId={clientId!}
          brand={b ?? null}
        />
      </ModalPresence>
      <ModalPresence open={editor === "rules" || editor === "rules-new"}>
        <EditRulesDrawer
          open={editor === "rules" || editor === "rules-new"}
          onClose={() => setEditor(null)}
          client={d}
          startWithNew={editor === "rules-new"}
        />
      </ModalPresence>
    </>
  );
}

/** Header line under "Brand": where the brand came from. */
function sourceLine(b: Brand): string {
  const edit = "Edit anything; Blip and Studio use it.";
  const look = starterLook(b.starter_look);
  if (b.source === "starter" && look) return `Starter look: ${look.name}. ${edit}`;
  if (b.source === "scan")
    return `${scanFoundLine(b.scan, formatShortDate(b.scan?.finished_at ?? b.updated_at))} ${edit}`;
  return `Set up by the team. ${edit}`;
}

function Lead({ children }: { children: ReactNode }) {
  return <p className="-mt-3 mb-4 text-small text-muted">{children}</p>;
}

function EditLink({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex min-h-11 items-center text-body-sm font-medium hover:underline md:min-h-8"
    >
      Edit
    </button>
  );
}

function SectionRow({ title, text, onOpen }: { title: string; text: string; onOpen: () => void }) {
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className="flex min-h-18 w-full items-center gap-3 rounded-card border border-line bg-surface px-5 py-4 text-left"
      >
        <span className="min-w-0 flex-1">
          <span className="block text-card">{title}</span>
          <span className="block truncate text-small text-muted">{text}</span>
        </span>
        <ChevronRight size={18} aria-hidden="true" className="text-muted" />
      </button>
    </li>
  );
}

const SECTION_TITLES: Record<Exclude<Section, null>, string> = {
  competitors: "Next to competitors",
  pillars: "Content pillars",
  voice: "Voice",
  assets: "Photos & assets",
  rules: "Rules",
  dna: "Design DNA",
};

function SectionPage({
  section,
  onClose,
  action,
  children,
}: {
  section: Section;
  onClose: () => void;
  action: ReactNode;
  children: ReactNode;
}) {
  return (
    <Drawer
      open={section !== null}
      onClose={onClose}
      title={section ? SECTION_TITLES[section] : "Brand"}
      backLabel="Brand"
      footer={action}
    >
      {children}
    </Drawer>
  );
}
