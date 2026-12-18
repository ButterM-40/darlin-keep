import { prisma } from "@/lib/db";
import type { Prisma } from "@/lib/generated/prisma/client";
import { levelOf, sanitizeBoons, type Boon, type HouseMember } from "@/lib/houses";
import type { CharacterSummary } from "@/lib/roles";

export const houseInclude = {
  owner: { select: { id: true, name: true, color: true } },
  members: {
    orderBy: { joinedAt: "asc" },
    select: {
      status: true,
      character: {
        select: {
          id: true,
          displayName: true,
          summary: true,
          portraitFileId: true,
          owner: { select: { id: true, name: true, color: true } },
        },
      },
    },
  },
} satisfies Prisma.HouseInclude;

type HouseRow = Prisma.HouseGetPayload<{ include: typeof houseInclude }>;

export interface HouseView {
  id: string;
  campaignId: string;
  name: string;
  words: string;
  owner: { id: string; name: string; color: string | null } | null;
  headId: string | null;
  keeperId: string | null;
  virtue: string;
  taboo: string;
  honor: number;
  shame: number;
  treasury: number;
  boons: Boon[];
  notes: string;
  members: HouseMember[];
}

export function toHouseView(row: HouseRow): HouseView {
  return {
    id: row.id,
    campaignId: row.campaignId,
    name: row.name,
    words: row.words,
    owner: row.owner,
    headId: row.headId,
    keeperId: row.keeperId,
    virtue: row.virtue,
    taboo: row.taboo,
    honor: row.honor,
    shame: row.shame,
    treasury: row.treasury,
    boons: sanitizeBoons(row.boons),
    notes: row.notes,
    members: row.members.map(({ status, character }) => {
      const classLevel = ((character.summary ?? {}) as CharacterSummary).classLevel ?? "";
      return {
        id: character.id,
        displayName: character.displayName,
        classLevel,
        level: levelOf(classLevel),
        status,
        owner: character.owner,
        portraitFileId: character.portraitFileId,
      };
    }),
  };
}

export async function listHouses(campaignId: string): Promise<HouseView[]> {
  const rows = await prisma.house.findMany({
    where: { campaignId },
    orderBy: { name: "asc" },
    include: houseInclude,
  });
  return rows.map(toHouseView);
}
