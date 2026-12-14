// Copy link (Figma 24a rows, 24b header): the client's address for a link, only while it's open.
import { useToast } from "../../../components/toast-context";
import { type ReviewLink, reviewUrl } from "../review-api";
import { linkState } from "../review-share";

/** Copy the client's address for a link (only while it's open). */
export function useCopyLink() {
  const toast = useToast();
  return async (link: Pick<ReviewLink, "name" | "share_token" | "expires_at" | "revoked_at">) => {
    if (linkState(link) !== "open") {
      toast.show({
        title: `“${link.name}” has ended. Make a new link in its settings first.`,
        pose: "error",
      });
      return;
    }
    try {
      await navigator.clipboard.writeText(reviewUrl(link.share_token));
      toast.show({ title: `Copied the review link for ${link.name}`, pose: "success" });
    } catch {
      toast.show({ title: "Couldn’t copy. Try again, or use Preview as client.", pose: "error" });
    }
  };
}
