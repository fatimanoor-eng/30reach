import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { useId, useState } from "react";
import { Button } from "../../components/Button";
import { Drawer } from "../../components/Drawer";
import { TextField } from "../../components/TextField";
import { useCurrentUser } from "../../lib/auth/useCurrentUser";
import { type ContentRule, firstNameFrom } from "../../lib/client-rules";
import { formatShortDate } from "../../lib/format";
import { type ClientDetails, useUpdateClient } from "../clients/clients-api";
import { RuleForm } from "../clients/RuleForm";
import { useSaveBrand } from "./brand-api";
import { type Brand, cleanPillars, cleanVoice, LIMITS, wordsText } from "./brand-rules";

const area =
  "[field-sizing:content] w-full resize-none rounded-control border border-line bg-surface px-3.5 py-2.5 text-body outline-none focus:border-ink";

function Footer({
  onCancel,
  onSave,
  busy,
  label,
  disabled = false,
  error,
}: {
  onCancel: () => void;
  onSave: () => void;
  busy: boolean;
  label: string;
  disabled?: boolean;
  error: string | null;
}) {
  return (
    <div className="flex flex-col gap-2">
      {error && (
        <p role="alert" className="text-small text-spark-text">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
        <Button onClick={onSave} disabled={busy || disabled}>
          {busy ? "Saving…" : label}
        </Button>
      </div>
    </div>
  );
}

/** Edit voice: description, traits, words to use / avoid, a sample line (18c Voice card). */
export function EditVoiceDrawer({
  open,
  onClose,
  clientId,
  brand,
}: {
  open: boolean;
  onClose: () => void;
  clientId: string;
  brand: Brand | null;
}) {
  const save = useSaveBrand(clientId);
  const v = brand?.voice ?? {};
  const [form, setForm] = useState({
    description: v.description ?? "",
    traits: wordsText(v.traits),
    use: wordsText(v.use),
    avoid: wordsText(v.avoid),
    sample: v.sample ?? "",
  });
  const [error, setError] = useState<string | null>(null);
  const descId = useId();
  const sampleId = useId();
  const set = (k: keyof typeof form) => (value: string) => setForm((f) => ({ ...f, [k]: value }));

  async function submit() {
    const r = cleanVoice(form);
    if ("problem" in r) return setError(r.problem);
    setError(null);
    try {
      await save.mutateAsync({ part: "voice", value: r.voice });
      onClose();
    } catch {
      setError("Couldn’t save the voice. Please try again.");
    }
  }

  return (
    <Drawer
      open={open}
      onClose={() => !save.isPending && onClose()}
      title="Edit voice"
      description="How posts should sound. Blip writes in this voice."
      footer={
        <Footer
          onCancel={onClose}
          onSave={() => void submit()}
          busy={save.isPending}
          label="Save voice"
          disabled={!form.description.trim()}
          error={error}
        />
      }
    >
      <div className="flex flex-col gap-5">
        <div>
          <label htmlFor={descId} className="mb-2 block ui-label text-muted">
            How they sound
          </label>
          <textarea
            id={descId}
            data-autofocus
            rows={3}
            maxLength={LIMITS.description}
            value={form.description}
            onChange={(e) => set("description")(e.target.value)}
            placeholder="e.g. Warm and plain-spoken. Confident, never pushy."
            className={`${area} min-h-24`}
          />
        </div>
        <TextField
          label="In three words"
          value={form.traits}
          onChange={(e) => set("traits")(e.target.value)}
          placeholder="e.g. Warm, Plain-spoken, Confident"
          message="Separate with commas. Up to 5."
        />
        <TextField
          label="Words we use"
          value={form.use}
          onChange={(e) => set("use")(e.target.value)}
          placeholder="e.g. simple, real, together"
          message="Separate with commas."
        />
        <TextField
          label="Words we avoid"
          value={form.avoid}
          onChange={(e) => set("avoid")(e.target.value)}
          placeholder="e.g. miracle, quick fix, guaranteed"
          message="Separate with commas."
        />
        <div>
          <label htmlFor={sampleId} className="mb-2 block ui-label text-muted">
            Sounds like
          </label>
          <textarea
            id={sampleId}
            rows={2}
            maxLength={LIMITS.sample}
            value={form.sample}
            onChange={(e) => set("sample")(e.target.value)}
            placeholder="One line they’d really say."
            className={`${area} min-h-20`}
          />
        </div>
      </div>
    </Drawer>
  );
}

/** Edit pillars: up to 6 topics, each a name and a short line; reorder with the arrows. */
export function EditPillarsDrawer({
  open,
  onClose,
  clientId,
  brand,
}: {
  open: boolean;
  onClose: () => void;
  clientId: string;
  brand: Brand | null;
}) {
  const save = useSaveBrand(clientId);
  const [rows, setRows] = useState(() =>
    (brand?.pillars.length ? brand.pillars : [{ id: "", name: "", description: "" }]).map((p) => ({
      ...p,
      key: p.id || crypto.randomUUID(),
    })),
  );
  const [error, setError] = useState<string | null>(null);
  const update = (key: string, patch: Partial<(typeof rows)[number]>) =>
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const move = (i: number, by: number) =>
    setRows((rs) => {
      const next = [...rs];
      const [r] = next.splice(i, 1);
      next.splice(i + by, 0, r);
      return next;
    });

  async function submit() {
    setError(null);
    try {
      await save.mutateAsync({ part: "pillars", value: cleanPillars(rows) });
      onClose();
    } catch {
      setError("Couldn’t save the pillars. Please try again.");
    }
  }

  return (
    <Drawer
      open={open}
      onClose={() => !save.isPending && onClose()}
      title="Edit pillars"
      description="The topics they post about. Studio suggests posts for each."
      footer={
        <Footer
          onCancel={onClose}
          onSave={() => void submit()}
          busy={save.isPending}
          label="Save pillars"
          error={error}
        />
      }
    >
      <ol className="flex flex-col gap-4">
        {rows.map((r, i) => (
          <li key={r.key} className="flex flex-col gap-3 rounded-card border border-line p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="ui-label text-muted">Pillar {i + 1}</span>
              <div className="flex">
                <IconButton
                  label={`Move pillar ${i + 1} up`}
                  disabled={i === 0}
                  onClick={() => move(i, -1)}
                >
                  <ArrowUp size={16} aria-hidden="true" />
                </IconButton>
                <IconButton
                  label={`Move pillar ${i + 1} down`}
                  disabled={i === rows.length - 1}
                  onClick={() => move(i, 1)}
                >
                  <ArrowDown size={16} aria-hidden="true" />
                </IconButton>
                <IconButton
                  label={`Remove pillar ${i + 1}`}
                  onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}
                >
                  <Trash2 size={16} aria-hidden="true" />
                </IconButton>
              </div>
            </div>
            <TextField
              label="Name"
              value={r.name}
              maxLength={LIMITS.pillarName}
              onChange={(e) => update(r.key, { name: e.target.value })}
              placeholder="e.g. Behind the scenes"
            />
            <TextField
              label="What it covers"
              value={r.description}
              maxLength={LIMITS.pillarDescription}
              onChange={(e) => update(r.key, { description: e.target.value })}
              placeholder="e.g. How things are made, and the people who make them."
            />
          </li>
        ))}
      </ol>
      {rows.length < LIMITS.pillars ? (
        <button
          type="button"
          onClick={() =>
            setRows((rs) => [
              ...rs,
              { id: "", name: "", description: "", key: crypto.randomUUID() },
            ])
          }
          className="mt-4 inline-flex min-h-11 items-center gap-1.5 text-small font-medium text-blue hover:underline md:min-h-8"
        >
          <Plus size={14} aria-hidden="true" />
          Add a pillar
        </button>
      ) : (
        <p className="mt-4 text-small text-muted">Up to 6 pillars.</p>
      )}
    </Drawer>
  );
}

function IconButton({
  label,
  onClick,
  disabled = false,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="inline-flex size-11 items-center justify-center rounded-full text-muted hover:bg-soft hover:text-ink disabled:opacity-30 md:size-8"
    >
      {children}
    </button>
  );
}

/**
 * Rules (18c "Add rule"): the client's content rules — the same list Client settings and the health checks
 * use (clients.content_rules). Changes save at once; "Done" confirms the rules part of the brand.
 */
export function EditRulesDrawer({
  open,
  onClose,
  client,
  startWithNew,
}: {
  open: boolean;
  onClose: () => void;
  client: ClientDetails;
  startWithNew: boolean;
}) {
  const me = useCurrentUser();
  const update = useUpdateClient(client.id);
  const confirm = useSaveBrand(client.id);
  const [editing, setEditing] = useState<string | null>(startWithNew ? "new" : null);
  const [error, setError] = useState<string | null>(null);
  const rules = client.content_rules;

  const run = (next: ContentRule[], after?: () => void) => {
    setError(null);
    update.mutate(
      { content_rules: next },
      { onSuccess: after, onError: () => setError("Couldn’t save. Please try again.") },
    );
  };
  const saveRule = (id: string, rule: string, why: string) =>
    run(
      id === "new"
        ? [
            ...rules,
            {
              id: `team-${crypto.randomUUID().slice(0, 8)}`,
              rule,
              why: why || null,
              source: "team",
              added_by_name: firstNameFrom(me.name, me.email),
              added_at: new Date().toISOString(),
            },
          ]
        : rules.map((r) => (r.id === id ? { ...r, rule, why: why || null } : r)),
      () => setEditing(null),
    );

  async function done() {
    setError(null);
    try {
      await confirm.mutateAsync({ part: "rules" });
      onClose();
    } catch {
      setError("Couldn’t save. Please try again.");
    }
  }

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="Rules"
      description="Posts never say these. Health checks use them too."
      footer={
        <Footer
          onCancel={onClose}
          onSave={() => void done()}
          busy={confirm.isPending}
          label="Done"
          disabled={editing !== null || update.isPending}
          error={error}
        />
      }
    >
      <ul className="flex flex-col">
        {rules.map((r) =>
          editing === r.id ? (
            <li key={r.id} className="border-t border-line py-3 first:border-t-0">
              <RuleForm
                initial={r}
                onCancel={() => setEditing(null)}
                onSave={(rule, why) => saveRule(r.id, rule, why)}
              />
            </li>
          ) : (
            <li
              key={r.id}
              className="flex flex-col gap-1 border-t border-line py-3 first:border-t-0"
            >
              <div className="flex items-start justify-between gap-3">
                <p className="text-body-sm font-medium">{r.rule}</p>
                <div className="flex shrink-0 gap-3">
                  <button
                    type="button"
                    onClick={() => setEditing(r.id)}
                    className="inline-flex min-h-11 min-w-11 items-center justify-center text-small font-medium text-blue hover:underline md:min-h-6 md:min-w-0"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => run(rules.filter((x) => x.id !== r.id))}
                    className="inline-flex min-h-11 min-w-11 items-center justify-center text-small text-muted hover:text-ink md:min-h-6 md:min-w-0"
                  >
                    Remove
                  </button>
                </div>
              </div>
              <RuleMeta rule={r} />
            </li>
          ),
        )}
        {rules.length === 0 && editing !== "new" && (
          <li className="text-body-sm text-muted">No rules yet.</li>
        )}
      </ul>
      {editing === "new" ? (
        <div className="mt-3 border-t border-line pt-3">
          <RuleForm
            onCancel={() => setEditing(null)}
            onSave={(rule, why) => saveRule("new", rule, why)}
          />
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setEditing("new")}
          className="mt-2 inline-flex min-h-11 items-center text-small font-medium text-blue hover:underline md:min-h-8"
        >
          + Add a rule
        </button>
      )}
    </Drawer>
  );
}

/** Why / quote line under a rule (18c: "“Results vary…” · acmehealth.com"). */
export function RuleMeta({ rule, website }: { rule: ContentRule; website?: string | null }) {
  if (rule.source === "blip" && rule.quote)
    return (
      <p className="text-small text-muted">
        “{rule.quote}” ·{" "}
        {website ? website.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "") : "from the site"}
      </p>
    );
  if (rule.why) return <p className="text-small text-muted">{rule.why}</p>;
  if (rule.source === "team")
    return (
      <p className="font-mono text-label text-muted">
        Added by {rule.added_by_name || "the team"}
        {rule.added_at ? ` · ${formatShortDate(rule.added_at)}` : ""}
      </p>
    );
  return null;
}
