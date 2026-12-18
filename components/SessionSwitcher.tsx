"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { switchCampaign } from "@/app/sessions/actions";
import type { CampaignOption } from "@/lib/campaigns";

const MANAGE = "__manage";

/** Picks which session the roster, houses, documents and forge show in this browser. */
export function SessionSwitcher({
  campaigns,
  currentId,
  defaultId,
}: {
  campaigns: CampaignOption[];
  currentId: string;
  defaultId: string | null;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  return (
    <select
      aria-label="Session"
      title="Active session"
      value={currentId}
      disabled={pending}
      onChange={(event) => {
        const id = event.target.value;
        if (id === MANAGE) {
          router.push("/sessions");
          return;
        }
        startTransition(() => switchCampaign(id));
      }}
      className="max-w-52 truncate rounded-md border border-ink-500 bg-ink-800 px-2 py-1 font-[family-name:var(--font-display)] text-sm text-gold outline-none focus:border-ember disabled:opacity-60"
    >
      {campaigns.map((campaign) => (
        <option key={campaign.id} value={campaign.id}>
          {campaign.private ? "🔒 " : ""}
          {campaign.name}
          {campaign.id === defaultId ? " ★" : ""}
        </option>
      ))}
      <option value={MANAGE}>New or manage sessions…</option>
    </select>
  );
}
