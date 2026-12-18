"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { Prisma } from "@/lib/generated/prisma/client";
import {
  checkSessionPassword,
  hashPassword,
  isUnlocked,
  rememberCampaign,
  unlockCampaign,
} from "@/lib/campaigns";

type Result = { ok: true } | { ok: false; error: string };

// The header names the current session on every page, so any change here
// re-renders the whole tree.
function refreshAll() {
  revalidatePath("/", "layout");
}

function cleanName(raw: string): string {
  return raw.trim().replace(/\s+/g, " ").slice(0, 60);
}

function cleanPassword(raw: string | null | undefined): string {
  return (raw ?? "").trim().slice(0, 200);
}

function nameTaken(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

const LOCKED: Result = { ok: false, error: "Unlock this session with its password first." };

/** Points this browser at another session. A private one asks for its password on arrival. */
export async function switchCampaign(id: string) {
  const exists = await prisma.campaign.count({ where: { id } });
  if (!exists) return;
  await rememberCampaign(id);
  refreshAll();
}

/**
 * Starts a session with an empty roster and switches this browser to it.
 * With a password it is private, and the creator's browser is unlocked.
 */
export async function createCampaign(rawName: string, rawPassword?: string): Promise<Result> {
  const name = cleanName(rawName);
  if (!name) return { ok: false, error: "Give the session a name." };
  const password = cleanPassword(rawPassword);

  try {
    const campaign = await prisma.campaign.create({
      data: { name, passwordHash: password ? hashPassword(password) : null },
      select: { id: true },
    });
    await rememberCampaign(campaign.id);
    if (password) await unlockCampaign(campaign.id, password);
  } catch (error) {
    if (nameTaken(error)) return { ok: false, error: `There is already a session called ${name}.` };
    throw error;
  }
  refreshAll();
  return { ok: true };
}

export async function renameCampaign(id: string, rawName: string): Promise<Result> {
  const name = cleanName(rawName);
  if (!name) return { ok: false, error: "Give the session a name." };
  if (!(await isUnlocked(id))) return LOCKED;

  try {
    await prisma.campaign.update({ where: { id }, data: { name } });
  } catch (error) {
    if (nameTaken(error)) return { ok: false, error: `There is already a session called ${name}.` };
    throw error;
  }
  refreshAll();
  return { ok: true };
}

/** Checks a private session's password and remembers it in this browser. */
export async function unlockSession(id: string, password: string): Promise<Result> {
  if (!(await unlockCampaign(id, cleanPassword(password)))) {
    return { ok: false, error: "That password isn't right." };
  }
  refreshAll();
  return { ok: true };
}

/**
 * Sets, changes or (with an empty password) removes a session's password.
 * A private session's current password must be given first: an unlock
 * cookie alone, say on a browser someone left open, isn't enough. Changing
 * it locks out every other browser until they enter the new one.
 */
export async function setSessionPassword(
  id: string,
  rawCurrent: string,
  rawPassword: string,
): Promise<Result> {
  if (!(await isUnlocked(id))) return LOCKED;
  const row = await prisma.campaign.findUnique({ where: { id }, select: { passwordHash: true } });
  if (!row) return { ok: false, error: "That session no longer exists." };
  if (row.passwordHash && !(await checkSessionPassword(id, cleanPassword(rawCurrent)))) {
    return { ok: false, error: "The current password isn't right." };
  }
  const password = cleanPassword(rawPassword);

  await prisma.campaign.update({
    where: { id },
    data: { passwordHash: password ? hashPassword(password) : null },
  });
  if (password) await unlockCampaign(id, password);
  refreshAll();
  return { ok: true };
}

/**
 * Makes this the session everybody lands on. Every browser that picked a
 * session before now follows it; anyone can still switch away afterwards.
 */
export async function makeDefaultSession(id: string): Promise<Result> {
  const exists = await prisma.campaign.count({ where: { id } });
  if (!exists) return { ok: false, error: "That session no longer exists." };

  const data = { defaultCampaignId: id, defaultSetAt: new Date() };
  await prisma.partySettings.upsert({
    where: { id: "party" },
    update: data,
    create: { id: "party", ...data },
  });
  // This browser follows too, even if it picked something a moment ago.
  await rememberCampaign(id);
  refreshAll();
  return { ok: true };
}

/**
 * Deletes a session but not the characters in it: they keep their sheets and
 * can be brought into another session. Its documents become shared by every
 * session rather than disappearing; its houses go with it.
 */
export async function deleteCampaign(id: string): Promise<Result> {
  const count = await prisma.campaign.count();
  if (count <= 1) return { ok: false, error: "The last session can't be deleted." };
  if (!(await isUnlocked(id))) return LOCKED;

  await prisma.campaign.deleteMany({ where: { id } });
  await prisma.partySettings.updateMany({
    where: { defaultCampaignId: id },
    data: { defaultCampaignId: null, defaultSetAt: null },
  });
  // A browser still pointing here falls back to the default or the oldest.
  refreshAll();
  return { ok: true };
}
