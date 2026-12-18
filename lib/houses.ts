import type { Status } from "@/lib/status";

// Kept free of any database import so the house editor, a client component,
// can work out Rank and the rest as values change.

/** Where a boon came from, as on the house roll. Anything else is kept as typed. */
export const BOON_EARNED = ["Founding", "Rank 1", "Rank 2", "Rank 3", "Rank 4", "Rank 5"];

export interface Boon {
  earned: string;
  name: string;
  effect: string;
}

export interface HouseMember {
  id: string;
  displayName: string;
  classLevel: string;
  level: number;
  status: Status;
  owner: { id: string; name: string; color: string | null };
  portraitFileId: string | null;
}

export interface HouseStats {
  /** Sum of the living members' levels. */
  strength: number;
  living: number;
  fallen: number;
  rank: number;
  /** How many living members the house can hold. */
  capacity: number;
  /** How many boons are in force. */
  boonSlots: number;
}

/**
 * The level written in a class & level box: every number in it added up, so
 * "Ranger 2, Specialist 2" is 4 and "Fighter Lvl 8" is 8. A box with no
 * number counts as 1, since anyone on a sheet is at least first level.
 */
export function levelOf(classLevel: string | undefined | null): number {
  const numbers = (classLevel ?? "").match(/\d+/g);
  if (!numbers) return 1;
  // Ignore anything that can't be a level, such as an XP total typed in the same box.
  const total = numbers
    .map(Number)
    .filter((n) => n > 0 && n <= 20)
    .reduce((a, b) => a + b, 0);
  return total || 1;
}

/**
 * Rank = (Strength + Honor − Shame) ÷ 5, rounded down, never below 0.
 * Capacity = 5 + Rank. Active boons = 1 + Rank. The fallen add nothing.
 */
export function houseStats(
  members: Pick<HouseMember, "level" | "status">[],
  honor: number,
  shame: number,
): HouseStats {
  const living = members.filter((m) => m.status !== "DEAD");
  const strength = living.reduce((sum, m) => sum + m.level, 0);
  const rank = Math.max(0, Math.floor((strength + honor - shame) / 5));
  return {
    strength,
    living: living.length,
    fallen: members.length - living.length,
    rank,
    capacity: 5 + rank,
    boonSlots: 1 + rank,
  };
}

/** 5d10 × 30 sp, rolled once when a house is founded. */
export function rollFoundingSilver(): { dice: number[]; silver: number } {
  const dice = Array.from({ length: 5 }, () => 1 + Math.floor(Math.random() * 10));
  return { dice, silver: dice.reduce((a, b) => a + b, 0) * 30 };
}

export function cleanText(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

/** Whole numbers only, kept within something a table would ever see. */
export function cleanInt(value: unknown, min: number, max: number): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.min(max, Math.max(min, Math.trunc(n)));
}

export function sanitizeBoons(raw: unknown): Boon[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, 30)
    .map((b) => {
      const row = (b ?? {}) as Record<string, unknown>;
      return {
        earned: cleanText(row.earned, 30),
        name: cleanText(row.name, 80),
        effect: cleanText(row.effect, 500),
      };
    })
    .filter((b) => b.earned || b.name || b.effect);
}

/** "Blackthorn" and "House Blackthorn" both read as "House Blackthorn". */
export function houseTitle(name: string): string {
  return /^house\s/i.test(name) ? name : `House ${name}`;
}
