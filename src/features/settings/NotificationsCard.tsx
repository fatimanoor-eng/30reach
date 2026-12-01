import { useState } from "react";
import { Button } from "../../components/Button";
import { Card } from "../../components/Card";
import { Chip } from "../../components/Chip";
import { SkeletonRows } from "../../components/Skeleton";
import { Switch } from "../../components/Switch";
import { NOTIFICATION_SETTINGS_ID, visibleTypes } from "../notifications/notify-settings";
import { useNotificationSettings, useSetInApp } from "../notifications/useNotificationSettings";

/**
 * Settings → Notifications (1 Dec 2026; the bell's "Notification settings ›" opens it). One switch per type
 * for the bell, saved for you only; a type switched off is never created for you. Credits low: admins only.
 * Email (N4) is on the shelf: the same types, greyed, "Coming soon". Calm like the 20a panel: mono labels,
 * thin dividers, no colour.
 */
export function NotificationsCard({ isAdmin }: { isAdmin: boolean }) {
  const settings = useNotificationSettings();
  const set = useSetInApp();
  const [error, setError] = useState(false);
  const types = visibleTypes(isAdmin);

  let inApp;
  if (settings.isPending) {
    inApp = (
      <div aria-busy="true" aria-label="Loading notification settings" className="py-2">
        <SkeletonRows count={4} />
      </div>
    );
  } else if (settings.isError) {
    inApp = (
      <div role="alert" className="flex flex-wrap items-center justify-between gap-3 py-3">
        <p className="text-body-sm text-muted">Couldn’t load your notification settings.</p>
        <Button variant="secondary" onClick={() => void settings.refetch()}>
          Try again
        </Button>
      </div>
    );
  } else {
    inApp = (
      <ul>
        {types.map((t) => (
          <li key={t.type} className="border-b border-line last:border-b-0">
            <label className="flex items-center gap-3 py-2.5">
              <span className="min-w-0 flex-1">
                <span className="block text-body-sm">{t.label}</span>
                <span className="block text-small text-muted">{t.hint}</span>
              </span>
              <Switch
                checked={settings.data[t.type]}
                label={`${t.label} in the app`}
                onChange={(on) => {
                  setError(false);
                  set.mutate({ type: t.type, on }, { onError: () => setError(true) });
                }}
              />
            </label>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <div id={NOTIFICATION_SETTINGS_ID} className="scroll-mt-20 md:scroll-mt-6">
      <Card title="Notifications">
        <p className="-mt-2 mb-4 text-small text-muted">
          What shows in your bell. Only you see these settings.
        </p>

        <h3 className="mb-1 mono-label text-muted">In the app</h3>
        {inApp}
        {error && (
          <p role="alert" className="mt-2 text-small text-spark-text">
            Couldn’t save that change. Please try again.
          </p>
        )}

        <div className="mt-6 mb-1 flex items-center gap-2">
          <h3 className="mono-label text-muted">Email</h3>
          <Chip className="uppercase">Coming soon</Chip>
        </div>
        <ul aria-label="Email (coming soon)">
          {types.map((t) => (
            <li
              key={t.type}
              className="flex items-center gap-3 border-b border-line py-1 last:border-b-0"
            >
              <span className="min-w-0 flex-1 text-body-sm text-muted">{t.label}</span>
              <Switch
                checked={false}
                disabled
                label={`${t.label} by email (coming soon)`}
                onChange={() => {}}
              />
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
