import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { canSee } from "@/lib/campaigns";
import { houseInclude, listHouses, toHouseView } from "@/lib/houseStore";
import { HouseTabs } from "@/components/HouseCard";
import { HouseEditor, type Candidate } from "@/components/HouseEditor";
import { PrivateNotice } from "@/components/SessionLock";
import type { CharacterSummary } from "@/lib/roles";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "House · Darlin Keep",
};

export default async function HousePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  const row = await prisma.house.findUnique({ where: { id }, include: houseInclude });
  if (!row) notFound();
  if (!(await canSee([row.campaignId]))) return <PrivateNotice />;

  const [houses, owners, characters] = await Promise.all([
    listHouses(row.campaignId),
    prisma.owner.findMany({ orderBy: { name: "asc" } }),
    // Anyone on this session's roster who isn't already sworn here.
    prisma.character.findMany({
      where: {
        campaigns: {
          some: {
            campaignId: row.campaignId,
            OR: [{ houseId: null }, { houseId: { not: id } }],
          },
        },
      },
      orderBy: { displayName: "asc" },
      select: {
        id: true,
        displayName: true,
        summary: true,
        campaigns: {
          where: { campaignId: row.campaignId },
          select: { house: { select: { name: true } } },
        },
      },
    }),
  ]);

  const candidates: Candidate[] = characters.map((c) => ({
    id: c.id,
    displayName: c.displayName,
    classLevel: ((c.summary ?? {}) as CharacterSummary).classLevel ?? "",
    houseName: c.campaigns[0]?.house?.name ?? null,
  }));

  return (
    <div className="mx-auto max-w-6xl">
      <HouseTabs houses={houses} currentId={id} />
      <HouseEditor key={id} house={toHouseView(row)} owners={owners} candidates={candidates} />
    </div>
  );
}
