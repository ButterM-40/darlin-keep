import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { prisma } from "@/lib/db";

/**
 * Which session this browser is looking at. It only filters the list pages
 * (roster, houses, documents, forge). Sessions are stored as Campaign rows;
 * the name predates the feature.
 *
 * The cookie holds "<id>.<ms>": the session and when this browser picked it.
 * Once someone makes a session the default for everyone, any browser that
 * picked before that moment follows the default.
 */
export const CAMPAIGN_COOKIE = "dk-campaign";

/** One cookie per private session this browser has the password for. */
const UNLOCK_PREFIX = "dk-unlock-";

const FIVE_YEARS = 60 * 60 * 24 * 365 * 5;

export interface CampaignOption {
  id: string;
  name: string;
  /** Has a password. */
  private: boolean;
}

export interface CurrentCampaign extends CampaignOption {
  /** Private and this browser has not given the password. */
  locked: boolean;
  isDefault: boolean;
}

export async function listCampaigns(): Promise<CampaignOption[]> {
  const rows = await prisma.campaign.findMany({
    orderBy: { createdAt: "asc" },
    select: { id: true, name: true, passwordHash: true },
  });
  return rows.map((row) => ({ id: row.id, name: row.name, private: row.passwordHash !== null }));
}

export async function getDefaultCampaign() {
  return prisma.partySettings.findUnique({
    where: { id: "party" },
    select: { defaultCampaignId: true, defaultSetAt: true },
  });
}

function parseChoice(raw: string | undefined): { id: string; at: number } | null {
  if (!raw) return null;
  const dot = raw.lastIndexOf(".");
  // Cookies from before defaults existed carry a bare id, picked "at 0".
  if (dot < 0) return { id: raw, at: 0 };
  return { id: raw.slice(0, dot), at: Number(raw.slice(dot + 1)) || 0 };
}

/**
 * The session this browser should show: its own pick, unless the party
 * default was set more recently; then the default; then the oldest session.
 * There is always at least one: the migration creates it and the last one
 * cannot be deleted, but an empty table still gets one rather than a page
 * that cannot render.
 */
export async function getCurrentCampaign(): Promise<CurrentCampaign> {
  const [campaigns, jar, party] = await Promise.all([
    listCampaigns(),
    cookies(),
    getDefaultCampaign(),
  ]);
  const choice = parseChoice(jar.get(CAMPAIGN_COOKIE)?.value);
  const defaultId = party?.defaultCampaignId ?? null;
  const defaultAt = party?.defaultSetAt?.getTime() ?? 0;
  const byId = (id: string | null | undefined) => campaigns.find((c) => c.id === id);

  const own = choice && choice.at >= defaultAt ? byId(choice.id) : undefined;
  let current = own ?? byId(defaultId) ?? byId(choice?.id) ?? campaigns[0];

  if (!current) {
    const created = await prisma.campaign.upsert({
      where: { name: "First session" },
      update: {},
      create: { name: "First session" },
      select: { id: true, name: true },
    });
    current = { ...created, private: false };
  }

  return {
    ...current,
    locked: current.private && !(await isUnlocked(current.id)),
    isDefault: current.id === defaultId,
  };
}

export async function rememberCampaign(id: string) {
  (await cookies()).set(CAMPAIGN_COOKIE, `${id}.${Date.now()}`, {
    path: "/",
    maxAge: FIVE_YEARS,
    sameSite: "lax",
  });
}

// ---- passwords --------------------------------------------------------------

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  return `${salt}:${scryptSync(password, salt, 32).toString("hex")}`;
}

function passwordMatches(password: string, stored: string): boolean {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const expected = Buffer.from(hash, "hex");
  const actual = scryptSync(password, salt, expected.length);
  return timingSafeEqual(actual, expected);
}

/** Whether this is the session's current password. False for an open session. */
export async function checkSessionPassword(id: string, password: string): Promise<boolean> {
  const row = await prisma.campaign.findUnique({
    where: { id },
    select: { passwordHash: true },
  });
  return Boolean(row?.passwordHash && passwordMatches(password, row.passwordHash));
}

/**
 * What the unlock cookie holds. Derived from the stored hash, which never
 * leaves the server, so it cannot be forged; changing the password changes
 * it, which locks every browser out again.
 */
function unlockToken(id: string, stored: string): string {
  return createHash("sha256").update(`${id}:${stored}`).digest("hex");
}

/** True for an open session, or a private one this browser has unlocked. */
export async function isUnlocked(id: string): Promise<boolean> {
  const row = await prisma.campaign.findUnique({
    where: { id },
    select: { passwordHash: true },
  });
  if (!row) return false;
  if (!row.passwordHash) return true;
  const cookie = (await cookies()).get(UNLOCK_PREFIX + id)?.value;
  return cookie === unlockToken(id, row.passwordHash);
}

/** Checks the password and, if right, remembers it in this browser. */
export async function unlockCampaign(id: string, password: string): Promise<boolean> {
  const row = await prisma.campaign.findUnique({
    where: { id },
    select: { passwordHash: true },
  });
  if (!row) return false;
  if (!row.passwordHash) return true;
  if (!passwordMatches(password, row.passwordHash)) return false;

  (await cookies()).set(UNLOCK_PREFIX + id, unlockToken(id, row.passwordHash), {
    path: "/",
    maxAge: FIVE_YEARS,
    sameSite: "lax",
    httpOnly: true,
  });
  return true;
}

/** Ids of private sessions this browser cannot see into. */
export async function lockedCampaignIds(): Promise<string[]> {
  const [rows, jar] = await Promise.all([
    prisma.campaign.findMany({
      where: { passwordHash: { not: null } },
      select: { id: true, passwordHash: true },
    }),
    cookies(),
  ]);
  return rows
    .filter(
      (row) => jar.get(UNLOCK_PREFIX + row.id)?.value !== unlockToken(row.id, row.passwordHash!),
    )
    .map((row) => row.id);
}

/**
 * Whether this browser may open something that belongs to these sessions:
 * yes if it is in no session, or in at least one it can see.
 */
export async function canSee(campaignIds: string[]): Promise<boolean> {
  if (campaignIds.length === 0) return true;
  const locked = new Set(await lockedCampaignIds());
  return campaignIds.some((id) => !locked.has(id));
}

/** A character whose every session is private and locked in this browser. */
export async function characterHidden(characterId: string): Promise<boolean> {
  const rows = await prisma.campaignMember.findMany({
    where: { characterId },
    select: { campaignId: true },
  });
  return !(await canSee(rows.map((row) => row.campaignId)));
}

/** A document filed under a private session this browser hasn't unlocked. */
export async function documentHidden(documentId: string): Promise<boolean> {
  const doc = await prisma.document.findUnique({
    where: { id: documentId },
    select: { campaignId: true },
  });
  return doc?.campaignId ? !(await canSee([doc.campaignId])) : false;
}

/** A notebook belonging to a hidden character. */
export async function notebookHidden(notebookId: string): Promise<boolean> {
  const notebook = await prisma.notebook.findUnique({
    where: { id: notebookId },
    select: { characterId: true },
  });
  return notebook ? characterHidden(notebook.characterId) : false;
}

/**
 * An uploaded file every user of which is hidden: a PDF or board image in a
 * locked session's documents, or a portrait or notebook image of a character
 * who is only in locked sessions. A file anything visible uses stays open.
 */
export async function fileHidden(fileId: string): Promise<boolean> {
  const file = await prisma.storedFile.findUnique({
    where: { id: fileId },
    select: {
      documents: { select: { campaignId: true } },
      boardItems: { select: { document: { select: { campaignId: true } } } },
      portraits: { select: { id: true } },
      notebookImages: { select: { notebook: { select: { characterId: true } } } },
    },
  });
  if (!file) return false;

  const documentSessions = [
    ...file.documents.map((d) => d.campaignId),
    ...file.boardItems.map((b) => b.document.campaignId),
  ];
  const characterIds = [
    ...file.portraits.map((c) => c.id),
    ...file.notebookImages.map((n) => n.notebook.characterId),
  ];
  if (documentSessions.length === 0 && characterIds.length === 0) return false;

  // A document shared with every session (no campaignId) is open to all.
  if (documentSessions.some((id) => id === null)) return false;
  if (documentSessions.length && (await canSee(documentSessions as string[]))) return false;
  for (const id of characterIds) if (!(await characterHidden(id))) return false;
  return true;
}

/** Prisma filter for sheets this browser may see: shared, or in a session it can open. */
export async function visibleTemplateWhere() {
  const locked = await lockedCampaignIds();
  return { OR: [{ campaignId: null }, { campaignId: { notIn: locked } }] };
}

/** A sheet uploaded inside a private session this browser hasn't unlocked. */
export async function templateHidden(templateId: string): Promise<boolean> {
  const template = await prisma.template.findUnique({
    where: { id: templateId },
    select: { campaignId: true },
  });
  return template?.campaignId ? !(await canSee([template.campaignId])) : false;
}

/** Where a new upload belongs: the current session if it is private, else everywhere. */
export async function uploadSessionId(): Promise<string | null> {
  const current = await getCurrentCampaign();
  return current.private ? current.id : null;
}
