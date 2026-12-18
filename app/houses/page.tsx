import type { Metadata } from "next";
import { prisma } from "@/lib/db";
import { getCurrentCampaign } from "@/lib/campaigns";
import { listHouses } from "@/lib/houseStore";
import { HouseCard, HouseTabs } from "@/components/HouseCard";
import { NewHouseForm } from "@/components/NewHouseForm";
import { SessionLocked } from "@/components/SessionLock";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Houses · Darlin Keep",
};

export default async function HousesPage() {
  const campaign = await getCurrentCampaign();
  if (campaign.locked) return <SessionLocked sessionId={campaign.id} name={campaign.name} />;

  const [houses, owners] = await Promise.all([
    listHouses(campaign.id),
    prisma.owner.findMany({ orderBy: { name: "asc" } }),
  ]);

  return (
    <div className="mx-auto max-w-6xl">
      <div className="mb-4">
        <h1 className="font-[family-name:var(--font-display)] text-2xl text-parchment">Houses</h1>
        <p className="mt-1 text-sm text-parchment-dim">
          Each player runs a house in {campaign.name}: its sworn members, standing and silver.
          Strength, Rank, capacity and boon slots are worked out from the members, so they keep up
          as characters level or fall.
        </p>
      </div>

      <HouseTabs houses={houses} currentId={null} />

      {houses.length === 0 ? (
        <p className="mb-8 rounded-xl border border-ink-600/70 bg-ink-800/50 p-8 text-center text-sm text-parchment-dim">
          No houses in this session yet. Found the first one below.
        </p>
      ) : (
        <ul className="mb-10 grid items-stretch gap-5 md:grid-cols-2 xl:grid-cols-3">
          {houses.map((house) => (
            <HouseCard key={house.id} house={house} />
          ))}
        </ul>
      )}

      <NewHouseForm campaignId={campaign.id} owners={owners} />
    </div>
  );
}
