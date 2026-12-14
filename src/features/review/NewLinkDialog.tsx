// "New review link" (Review Part 1; Round A 14 Dec: also from "New link" on the links list): name it, make it.
// The reviewer's name is copied from this client's last link (useCreateLink).
import { useState } from "react";
import { ResponsiveDialog } from "../../components/ResponsiveDialog";
import { TextField } from "../../components/TextField";
import { type ReviewLink, useCreateLink } from "./review-api";

export function NewLinkDialog({
  open,
  clientId,
  onClose,
  onCreated,
}: {
  open: boolean;
  clientId: string;
  onClose: () => void;
  onCreated: (link: ReviewLink) => void;
}) {
  const create = useCreateLink(clientId);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const trimmed = name.trim();
  const close = () => {
    if (create.isPending) return;
    setName("");
    setError(null);
    onClose();
  };
  const submit = () => {
    if (!trimmed || trimmed.length > 80 || create.isPending) return;
    create.mutate(trimmed, {
      onSuccess: (link) => {
        setName("");
        setError(null);
        onCreated(link);
      },
      onError: (e) => setError(e.message),
    });
  };
  return (
    <ResponsiveDialog
      open={open}
      onClose={close}
      title="New review link"
      description="Name it so the team knows what’s in it, e.g. the client and the week."
      primary={{
        label: create.isPending ? "Making the link…" : "Make link",
        onClick: submit,
        disabled: !trimmed || trimmed.length > 80 || create.isPending,
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <TextField
          label="Name"
          value={name}
          autoFocus
          maxLength={80}
          placeholder="e.g. Week 1 or December posts"
          onChange={(e) => {
            setName(e.target.value);
            setError(null);
          }}
          tone={error ? "error" : "default"}
          message={error ?? undefined}
        />
      </form>
    </ResponsiveDialog>
  );
}
