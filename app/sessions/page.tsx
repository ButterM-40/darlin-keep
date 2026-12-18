import type { Metadata } from "next";
import { prisma } from "@/lib/db";
import { getCurrentCampaign, getDefaultCampaign, lockedCampaignIds } from "@/lib/campaigns";
import { SessionManager } from "@/components/SessionManager";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Sessions · Darlin Keep",
};

export default async function SessionsPage() {
  const [campaigns, current, party, locked] = await Promise.all([
    prisma.campaign.findMany({
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        name: true,
        passwordHash: true,
        _count: { select: { members: true, documents: true, houses: true } },
      },
    }),
    getCurrentCampaign(),
    getDefaultCampaign(),
    lockedCampaignIds(),
  ]);

  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="font-[family-name:var(--font-display)] text-2xl text-parchment">Sessions</h1>
      <p className="mt-1 mb-6 text-sm text-parchment-dim">
        The active session decides what the roster, houses, documents and forge show. Make one the
        default and everybody opening the site lands on it; anyone can still switch away. A session
        with a password stays hidden until it&apos;s entered, and each browser remembers the
        password once given.
      </p>

      <SessionManager
        currentId={current.id}
        defaultId={party?.defaultCampaignId ?? null}
        sessions={campaigns.map((c) => ({
          id: c.id,
          name: c.name,
          private: c.passwordHash !== null,
          locked: locked.includes(c.id),
          characters: c._count.members,
          houses: c._count.houses,
          documents: c._count.documents,
        }))}
      />
    </div>
  );
}
