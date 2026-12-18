"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { Prisma } from "@/lib/generated/prisma/client";
import { isUnlocked } from "@/lib/campaigns";
import { cleanInt, cleanText, rollFoundingSilver, sanitizeBoons } from "@/lib/houses";

type Failure = { ok: false; error: string };
type Result = { ok: true } | Failure;

const MAX_SILVER = 10_000_000;
const LOCKED: Failure = { ok: false, error: "Unlock this session with its password first." };
const GONE: Failure = { ok: false, error: "That house no longer exists." };

function refresh(id?: string) {
  revalidatePath("/houses");
  if (id) revalidatePath(`/houses/${id}`);
  // Roster cards name each character's house.
  revalidatePath("/");
}

function nameTaken(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

/** The house's session, if this browser may change it. */
async function sessionOf(houseId: string): Promise<string | Failure> {
  const house = await prisma.house.findUnique({
    where: { id: houseId },
    select: { campaignId: true },
  });
  if (!house) return GONE;
  if (!(await isUnlocked(house.campaignId))) return LOCKED;
  return house.campaignId;
}

export async function createHouse(
  campaignId: string,
  rawName: string,
  ownerId: string | null,
): Promise<{ ok: true; id: string } | Failure> {
  const name = cleanText(rawName, 60).replace(/\s+/g, " ");
  if (!name) return { ok: false, error: "Give the house a name." };
  if (!(await isUnlocked(campaignId))) return LOCKED;

  try {
    const house = await prisma.house.create({
      data: { campaignId, name, ownerId: ownerId || null },
      select: { id: true },
    });
    refresh(house.id);
    return { ok: true, id: house.id };
  } catch (error) {
    if (nameTaken(error)) return { ok: false, error: `${name} already exists in this session.` };
    throw error;
  }
}

export interface HousePatch {
  name?: string;
  words?: string;
  ownerId?: string | null;
  headId?: string | null;
  keeperId?: string | null;
  virtue?: string;
  taboo?: string;
  honor?: number;
  shame?: number;
  treasury?: number;
  boons?: unknown;
  notes?: string;
}

/** Saves whichever fields changed. Everything is cleaned on the way in. */
export async function updateHouse(id: string, patch: HousePatch): Promise<Result> {
  const campaignId = await sessionOf(id);
  if (typeof campaignId !== "string") return campaignId;

  const data: Prisma.HouseUncheckedUpdateInput = {};
  if (patch.name !== undefined) {
    const name = cleanText(patch.name, 60).replace(/\s+/g, " ");
    if (!name) return { ok: false, error: "A house needs a name." };
    data.name = name;
  }
  if (patch.words !== undefined) data.words = cleanText(patch.words, 200);
  if (patch.virtue !== undefined) data.virtue = cleanText(patch.virtue, 80);
  if (patch.taboo !== undefined) data.taboo = cleanText(patch.taboo, 80);
  if (patch.notes !== undefined) data.notes = cleanText(patch.notes, 5000);
  if (patch.honor !== undefined) data.honor = cleanInt(patch.honor, 0, 999);
  if (patch.shame !== undefined) data.shame = cleanInt(patch.shame, 0, 999);
  if (patch.treasury !== undefined) data.treasury = cleanInt(patch.treasury, 0, MAX_SILVER);
  if (patch.boons !== undefined)
    data.boons = sanitizeBoons(patch.boons) as unknown as Prisma.InputJsonArray;
  if (patch.ownerId !== undefined) data.ownerId = patch.ownerId || null;

  // The head and the keeper must be sworn to this house.
  for (const key of ["headId", "keeperId"] as const) {
    const characterId = patch[key];
    if (characterId === undefined) continue;
    if (characterId) {
      const sworn = await prisma.campaignMember.count({
        where: { campaignId, characterId, houseId: id },
      });
      if (!sworn) return { ok: false, error: "Only a sworn member can hold that post." };
    }
    data[key] = characterId || null;
  }

  try {
    await prisma.house.update({ where: { id }, data });
  } catch (error) {
    if (nameTaken(error))
      return { ok: false, error: "Another house in this session has that name." };
    throw error;
  }
  refresh(id);
  return { ok: true };
}

/**
 * Adds to or spends from the treasury in one step, so two people paying out
 * at once can't overwrite each other. The purse can't go below zero.
 */
export async function adjustTreasury(id: string, delta: number): Promise<Result> {
  const campaignId = await sessionOf(id);
  if (typeof campaignId !== "string") return campaignId;
  const amount = cleanInt(delta, -MAX_SILVER, MAX_SILVER);
  if (!amount) return { ok: true };

  const updated = await prisma.house.updateMany({
    where: { id, treasury: { gte: amount < 0 ? -amount : 0 } },
    data: { treasury: { increment: amount } },
  });
  if (!updated.count) return { ok: false, error: "The treasury doesn't hold that much." };
  refresh(id);
  return { ok: true };
}

/** 5d10 × 30 sp into an empty treasury, as at founding. */
export async function rollFoundingTreasury(
  id: string,
): Promise<{ ok: true; dice: number[]; silver: number } | Failure> {
  const campaignId = await sessionOf(id);
  if (typeof campaignId !== "string") return campaignId;

  const roll = rollFoundingSilver();
  const updated = await prisma.house.updateMany({
    where: { id, treasury: 0 },
    data: { treasury: roll.silver },
  });
  if (!updated.count) return { ok: false, error: "The treasury already holds silver." };
  refresh(id);
  return { ok: true, ...roll };
}

/**
 * Swears a character on this session's roster to this house. Someone sworn
 * to another house in this session changes house.
 */
export async function swearMember(id: string, characterId: string): Promise<Result> {
  const campaignId = await sessionOf(id);
  if (typeof campaignId !== "string") return campaignId;

  const sworn = await prisma.campaignMember.updateMany({
    where: { campaignId, characterId },
    data: { houseId: id },
  });
  if (!sworn.count) return { ok: false, error: "Bring them onto this session's roster first." };
  // Leaving a house also leaves any post held there.
  await prisma.house.updateMany({
    where: { campaignId, id: { not: id }, headId: characterId },
    data: { headId: null },
  });
  await prisma.house.updateMany({
    where: { campaignId, id: { not: id }, keeperId: characterId },
    data: { keeperId: null },
  });
  refresh(id);
  return { ok: true };
}

/** Releases a character from the house. They stay on the session's roster. */
export async function releaseMember(id: string, characterId: string): Promise<Result> {
  const campaignId = await sessionOf(id);
  if (typeof campaignId !== "string") return campaignId;

  await prisma.campaignMember.updateMany({
    where: { campaignId, characterId, houseId: id },
    data: { houseId: null },
  });
  await prisma.house.updateMany({ where: { id, headId: characterId }, data: { headId: null } });
  await prisma.house.updateMany({ where: { id, keeperId: characterId }, data: { keeperId: null } });
  refresh(id);
  return { ok: true };
}

/** Deletes the house only. Its members stay on the roster, unsworn. */
export async function deleteHouse(id: string): Promise<Result> {
  const campaignId = await sessionOf(id);
  if (typeof campaignId !== "string") return campaignId;

  await prisma.house.delete({ where: { id } });
  refresh();
  return { ok: true };
}
