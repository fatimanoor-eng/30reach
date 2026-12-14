// Review v2, Round E (15 Dec 2026, Fatima): who a client writes to for a new review link (23i). One email to both
// addresses at once. Change them here.
export const NEW_LINK_CONTACTS = [
  "fatima.noor@breakthirty.com",
  "hamza.shehzad@breakthirty.com",
] as const;

/** "mailto:a@…,b@…?subject=New%20review%20link%20please%3A%20Week%204" (no link name: the bare subject). */
export function newLinkMailto(linkName: string | null | undefined): string {
  const name = linkName?.trim();
  const subject = name ? `New review link please: ${name}` : "New review link please";
  return `mailto:${NEW_LINK_CONTACTS.join(",")}?subject=${encodeURIComponent(subject)}`;
}
