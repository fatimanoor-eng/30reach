// A chat's ⋯ menu (4 Dec 2026): Rename (a small dialog) and Delete (with a confirm; the posts it made stay).
// Always visible, on the Chats drawer, the Recent list on Studio's start page and the Chats page.
import { useState } from "react";
import { useNavigate } from "react-router";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { ModalPresence } from "../../components/ModalPresence";
import { MoreMenu } from "../../components/MoreMenu";
import { ResponsiveDialog } from "../../components/ResponsiveDialog";
import { TextField } from "../../components/TextField";
import { useToast } from "../../components/toast-context";
import { useClientPath } from "../../lib/useClient";
import type { ChatRow } from "./blip-logic";
import { useChatActions } from "./chat-api";

export function ChatMenu({
  chat,
  clientId,
  currentId,
  onLeave,
}: {
  chat: ChatRow;
  clientId: string | undefined;
  /** The chat open on screen: deleting it goes back to Studio. */
  currentId?: string;
  /** Called before leaving a deleted open chat (e.g. close the drawer). */
  onLeave?: () => void;
}) {
  const { rename, remove } = useChatActions(clientId);
  const toast = useToast();
  const navigate = useNavigate();
  const path = useClientPath();
  const [renaming, setRenaming] = useState(false);
  const [title, setTitle] = useState(chat.title);
  const [deleting, setDeleting] = useState(false);
  const name = chat.title || "Untitled chat";

  function save() {
    const t = title.trim();
    if (!t || t === chat.title) return setRenaming(false);
    rename.mutate(
      { id: chat.id, title: t },
      {
        onSuccess: () => setRenaming(false),
        onError: () => toast.show({ title: "Couldn’t rename the chat. Try again.", pose: "error" }),
      },
    );
  }

  return (
    <>
      <MoreMenu
        label={`Actions for ${name}`}
        items={[
          {
            label: "Rename",
            onSelect: () => {
              setTitle(chat.title);
              setRenaming(true);
            },
          },
          { label: "Delete", danger: true, onSelect: () => setDeleting(true) },
        ]}
      />
      <ModalPresence open={renaming}>
        <ResponsiveDialog
          open={renaming}
          onClose={() => !rename.isPending && setRenaming(false)}
          title="Rename chat"
          primary={{
            label: rename.isPending ? "Saving…" : "Save",
            disabled: rename.isPending || !title.trim(),
            onClick: save,
          }}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              save();
            }}
          >
            <TextField
              label="Chat name"
              value={title}
              maxLength={120}
              autoFocus
              onChange={(e) => setTitle(e.target.value)}
            />
          </form>
        </ResponsiveDialog>
      </ModalPresence>
      <ModalPresence open={deleting}>
        <ConfirmDialog
          open={deleting}
          onClose={() => !remove.isPending && setDeleting(false)}
          title="Delete this chat?"
          description="The posts it made stay in Studio."
          confirmLabel="Delete chat"
          busy={remove.isPending}
          onConfirm={() =>
            remove.mutate(chat.id, {
              onSuccess: () => {
                setDeleting(false);
                toast.show({ title: "Chat deleted", pose: "success" });
                if (chat.id === currentId) {
                  onLeave?.();
                  navigate(path("/studio"));
                }
              },
              onError: () =>
                toast.show({ title: "Couldn’t delete the chat. Try again.", pose: "error" }),
            })
          }
        />
      </ModalPresence>
    </>
  );
}
