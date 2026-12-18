"use client";

import {
  useState,
  useSyncExternalStore,
  useTransition,
  type DragEvent,
  type ReactNode,
} from "react";
import {
  assignOwner,
  joinCampaign,
  leaveCampaign,
  moveCharacter,
  removeCharacter,
} from "@/app/actions";
import { releaseMember, swearMember } from "@/app/houses/actions";
import { AddCharacterDialog } from "@/components/AddCharacterDialog";
import { CharacterCard, type RosterCharacter } from "@/components/CharacterCard";
import { useConfirm } from "@/components/ConfirmDialog";
import { houseTitle } from "@/lib/houses";
import { ROSTER_ORDER, STATUS_LABELS, type Status } from "@/lib/status";
import type { OwnerOption } from "@/components/WhoAmI";
import type { CardStyle } from "@/lib/themes";

export interface RosterHouse {
  id: string;
  name: string;
  /** The player's colour. */
  color: string | null;
}

const BLURB: Record<Status, string> = {
  ACTIVE_PARTY: "Out on the road right now.",
  ALIVE: "Retired, benched, or waiting for a call.",
  DEAD: "Gone, but on the record.",
};

const EMPTY: Record<Status, string> = {
  ACTIVE_PARTY: "Drag someone here to send them out.",
  ALIVE: "Nobody waiting in the wings.",
  DEAD: "No losses yet.",
};

/** Stands for "sworn to no house" wherever a house id would go. */
const NO_HOUSE = "none";

const houseKey = (character: RosterCharacter) => character.house?.id ?? NO_HOUSE;

// Which house this browser is looking at on the roster, per session ("" for
// all), kept in localStorage and read through useSyncExternalStore like
// WhoAmI does, so the server render and the first client render agree.
const focusListeners = new Set<() => void>();

function subscribeFocus(onChange: () => void) {
  focusListeners.add(onChange);
  window.addEventListener("storage", onChange);
  return () => {
    focusListeners.delete(onChange);
    window.removeEventListener("storage", onChange);
  };
}

function focusStorageKey(campaignId: string) {
  return `dk.roster.house.${campaignId}`;
}

function readFocus(campaignId: string): string {
  try {
    return localStorage.getItem(focusStorageKey(campaignId)) ?? "";
  } catch {
    return "";
  }
}

function writeFocus(campaignId: string, houseId: string) {
  try {
    if (houseId) localStorage.setItem(focusStorageKey(campaignId), houseId);
    else localStorage.removeItem(focusStorageKey(campaignId));
  } catch {
    // Blocked storage: the choice just won't outlive the page.
  }
  focusListeners.forEach((notify) => notify());
}

/**
 * Holds one session's roster in local state so a drag lands instantly and the
 * server catches up behind it. Owner changes, deletions and characters coming
 * in from other sessions go through here too, so a card never shows a value
 * the board has already moved past.
 *
 * The Alive row is split by house; dropping a card on a house's group swears
 * them in. Tabs along the top narrow the roster to one house.
 */
export function RosterBoard({
  campaignId,
  campaignName,
  initialCharacters,
  others: initialOthers,
  owners,
  houses,
  cardStyle,
}: {
  campaignId: string;
  campaignName: string;
  initialCharacters: RosterCharacter[];
  /** Characters not on this session's roster, who can be brought in. */
  others: RosterCharacter[];
  owners: OwnerOption[];
  houses: RosterHouse[];
  cardStyle: CardStyle;
}) {
  const [characters, setCharacters] = useState(initialCharacters);
  const [others, setOthers] = useState(initialOthers);
  const [dragging, setDragging] = useState<string | null>(null);
  /** The row, or "ALIVE:<house>" for one house's group, under the cursor. */
  const [hovered, setHovered] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const { confirm, dialog } = useConfirm();

  const storedFocus = useSyncExternalStore(
    subscribeFocus,
    () => readFocus(campaignId),
    () => "",
  );

  // Houses, then the unsworn. A session with no houses keeps the plain roster.
  const groups: RosterHouse[] = houses.length
    ? [...houses, { id: NO_HOUSE, name: "No house", color: null }]
    : [];
  // A remembered house that has since been deleted falls back to all.
  const focus = groups.some((h) => h.id === storedFocus) ? storedFocus : "";
  const shownGroups = focus ? groups.filter((h) => h.id === focus) : groups;
  const viewOptions = [
    { id: "", label: "All houses", color: null as string | null, count: characters.length },
    ...groups.map((house) => ({
      id: house.id,
      // The tabs sit under a "house" heading already; "Ashford" reads cleaner than "House Ashford".
      label: house.id === NO_HOUSE ? "No house" : house.name.replace(/^house\s+/i, ""),
      color: house.color,
      count: characters.filter((c) => houseKey(c) === house.id).length,
    })),
  ];
  // The active party is always shown: picking a house only narrows the other rows.
  const visible = focus
    ? characters.filter((c) => c.status === "ACTIVE_PARTY" || houseKey(c) === focus)
    : characters;

  function optimistic(
    apply: (current: RosterCharacter[]) => RosterCharacter[],
    persist: () => Promise<unknown>,
    applyOthers?: (current: RosterCharacter[]) => RosterCharacter[],
  ) {
    const rollback = characters;
    const rollbackOthers = others;
    setCharacters(apply);
    if (applyOthers) setOthers(applyOthers);
    startTransition(async () => {
      try {
        const result = await persist();
        if (result && typeof result === "object" && "ok" in result && !result.ok) {
          throw new Error("rejected");
        }
      } catch {
        setCharacters(rollback);
        setOthers(rollbackOthers);
      }
    });
  }

  function move(id: string, status: Status) {
    const character = characters.find((c) => c.id === id);
    if (!character || character.status === status) return;
    optimistic(
      (current) => current.map((c) => (c.id === id ? { ...c, status } : c)),
      () => moveCharacter(campaignId, id, status),
    );
  }

  /** Into the Alive row under one house, swearing them in or releasing them. */
  function moveToHouse(id: string, house: RosterHouse) {
    const character = characters.find((c) => c.id === id);
    if (!character) return;
    const toHouse = house.id === NO_HOUSE ? null : { id: house.id, name: house.name };
    const sameHouse = (character.house?.id ?? null) === (toHouse?.id ?? null);
    if (character.status === "ALIVE" && sameHouse) return;

    optimistic(
      (current) =>
        current.map((c) => (c.id === id ? { ...c, status: "ALIVE", house: toHouse } : c)),
      async () => {
        if (character.status !== "ALIVE") await moveCharacter(campaignId, id, "ALIVE");
        if (sameHouse) return;
        if (toHouse) return swearMember(toHouse.id, id);
        if (character.house) return releaseMember(character.house.id, id);
      },
    );
  }

  function changeOwner(id: string, ownerId: string) {
    const owner = owners.find((o) => o.id === ownerId);
    if (!owner) return;
    optimistic(
      (current) => current.map((c) => (c.id === id ? { ...c, owner } : c)),
      () => assignOwner(id, ownerId),
    );
  }

  function bringIn(id: string) {
    const character = others.find((c) => c.id === id);
    if (!character) return;
    // Arrives in the middle row; dragging it to the party is one move away.
    const arriving = { ...character, status: "ALIVE" as const, house: null };
    optimistic(
      (current) => [arriving, ...current],
      () => joinCampaign(campaignId, id, "ALIVE"),
      (current) => current.filter((c) => c.id !== id),
    );
  }

  /**
   * A character on other rosters only leaves this one; a character nowhere
   * else is deleted outright, as before sessions existed.
   */
  async function remove(id: string) {
    const character = characters.find((c) => c.id === id);
    if (!character) return;
    if (character.elsewhere.length === 0) {
      const ok = await confirm({
        title: `Delete ${character.displayName}?`,
        body: (
          <p>
            Their sheet and everything attached to it (picture, notebooks, forge records) will be
            gone for good.
          </p>
        ),
        confirmLabel: "Delete character",
      });
      if (!ok) return;
      optimistic(
        (current) => current.filter((c) => c.id !== id),
        () => removeCharacter(id),
      );
      return;
    }
    optimistic(
      (current) => current.filter((c) => c.id !== id),
      () => leaveCampaign(campaignId, id),
      (current) =>
        [...current, { ...character, house: null }].sort((a, b) =>
          a.displayName.localeCompare(b.displayName),
        ),
    );
  }

  /** Drag-over/leave/drop wiring for a drop zone named `target`. */
  function dropZone(target: string, onDrop: (id: string) => void) {
    return {
      onDragOver: (event: DragEvent) => {
        // Only preventDefault marks this as a valid drop target.
        event.preventDefault();
        event.stopPropagation();
        setHovered(target);
      },
      onDragLeave: (event: DragEvent<HTMLElement>) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node)) {
          setHovered((prev) => (prev === target ? null : prev));
        }
      },
      onDrop: (event: DragEvent) => {
        event.preventDefault();
        event.stopPropagation();
        const id = event.dataTransfer.getData("text/plain");
        if (id) onDrop(id);
        setHovered(null);
        setDragging(null);
      },
    };
  }

  function outline(active: boolean) {
    return active
      ? "rounded-xl outline-2 outline-dashed outline-ember/70 outline-offset-4 transition"
      : "rounded-xl outline-2 outline-dashed outline-transparent outline-offset-4 transition";
  }

  function cards(group: RosterCharacter[], emptyText: ReactNode) {
    if (group.length === 0) {
      return <p className="py-6 text-center text-sm text-parchment-dim/50">{emptyText}</p>;
    }
    return (
      <ul className="grid items-start gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {group.map((character) => (
          <CharacterCard
            key={character.id}
            character={character}
            cardStyle={cardStyle}
            owners={owners}
            isDragging={dragging === character.id}
            onDragStart={() => setDragging(character.id)}
            onDragEnd={() => {
              setDragging(null);
              setHovered(null);
            }}
            onOwnerChange={(ownerId) => changeOwner(character.id, ownerId)}
            onRemove={() => void remove(character.id)}
          />
        ))}
      </ul>
    );
  }

  /** Houses with nobody in the Alive row, for the folded line under it. */
  function emptyAlive(alive: RosterCharacter[]) {
    return houses
      .filter((house) => !alive.some((c) => houseKey(c) === house.id))
      .map((house) => houseTitle(house.name));
  }

  const draggedCharacter = dragging ? characters.find((c) => c.id === dragging) : undefined;

  return (
    <div className="space-y-10">
      {dialog}
      <div className="flex flex-wrap items-center gap-3">
        {groups.length ? (
          <>
            {/* Phones get a menu; six houses of tabs won't fit across one. */}
            <select
              aria-label="Show house"
              value={focus}
              onChange={(event) => writeFocus(campaignId, event.target.value)}
              className="min-w-0 flex-1 rounded-md border border-ink-500 bg-ink-800 px-3 py-2 text-sm text-parchment outline-none focus:border-ember sm:hidden"
            >
              {viewOptions.map((option) => (
                <option key={option.id || "all"} value={option.id}>
                  {option.label} ({option.count})
                </option>
              ))}
            </select>
            <nav
              aria-label="Show house"
              className="hidden min-w-0 flex-1 flex-wrap gap-1.5 sm:flex"
            >
              {viewOptions.map((option) => {
                const active = option.id === focus;
                return (
                  <button
                    key={option.id || "all"}
                    type="button"
                    aria-pressed={active}
                    onClick={() => writeFocus(campaignId, option.id)}
                    className={
                      "flex items-center gap-2 rounded-full border px-3 py-1 text-sm whitespace-nowrap transition " +
                      (active
                        ? "border-ember bg-ember/15 text-parchment"
                        : "border-ink-600 text-parchment-dim hover:border-ink-500 hover:text-parchment")
                    }
                  >
                    {option.id ? (
                      <span
                        aria-hidden
                        className="size-2 shrink-0 rounded-full"
                        style={
                          option.id === NO_HOUSE
                            ? { boxShadow: "inset 0 0 0 1px var(--color-parchment-dim)" }
                            : { background: option.color ?? "var(--color-owner-default)" }
                        }
                      />
                    ) : null}
                    {option.label}
                    <span
                      className={"text-xs " + (active ? "text-ember" : "text-parchment-dim/70")}
                    >
                      {option.count}
                    </span>
                  </button>
                );
              })}
            </nav>
          </>
        ) : null}
        <div className="ml-auto shrink-0">
          <AddCharacterDialog characters={others} campaignName={campaignName} onPick={bringIn} />
        </div>
      </div>

      {ROSTER_ORDER.map((status) => {
        const group = visible.filter((c) => c.status === status);
        const draggedFromHere = draggedCharacter?.status === status;
        const splitByHouse = status === "ALIVE" && groups.length > 0;

        return (
          <section key={status} {...dropZone(status, (id) => move(id, status))}>
            <div className="mb-4 flex items-baseline gap-3 border-b border-ink-600/70 pb-2">
              <h2 className="font-[family-name:var(--font-display)] text-xl text-parchment">
                {STATUS_LABELS[status]}
              </h2>
              <span className="text-xs text-parchment-dim">{group.length}</span>
              <span className="ml-auto text-xs text-parchment-dim/70">{BLURB[status]}</span>
            </div>

            {splitByHouse ? (
              <div className="space-y-8">
                {shownGroups.map((house) => {
                  const target = `ALIVE:${house.id}`;
                  const members = group.filter((c) => houseKey(c) === house.id);
                  // With every house showing, empty ones fold into one line below,
                  // and only open up as drop targets while a card is being dragged.
                  if (!focus && !dragging && members.length === 0) return null;
                  const alreadyHere =
                    draggedCharacter?.status === "ALIVE" && houseKey(draggedCharacter) === house.id;
                  return (
                    <div key={house.id} {...dropZone(target, (id) => moveToHouse(id, house))}>
                      <h3 className="mb-3 flex items-baseline gap-2 text-sm text-parchment-dim">
                        <span
                          aria-hidden
                          className="size-2 self-center rounded-full"
                          style={{ background: house.color ?? "var(--color-owner-default)" }}
                        />
                        <span className="font-[family-name:var(--font-display)] text-base text-gold">
                          {house.id === NO_HOUSE
                            ? "Alive, sworn to no house"
                            : `Alive in ${houseTitle(house.name)}`}
                        </span>
                        <span className="text-xs">{members.length}</span>
                      </h3>
                      <div
                        className={outline(hovered === target && dragging !== null && !alreadyHere)}
                      >
                        {cards(
                          members,
                          dragging
                            ? house.id === NO_HOUSE
                              ? "Drag someone here to release them from their house."
                              : `Drag someone here to swear them to ${houseTitle(house.name)}.`
                            : "Nobody here yet.",
                        )}
                      </div>
                    </div>
                  );
                })}
                {!focus && !dragging ? <EmptyHouses names={emptyAlive(group)} /> : null}
              </div>
            ) : (
              <div className={outline(hovered === status && dragging !== null && !draggedFromHere)}>
                {cards(group, dragging ? EMPTY[status] : "Nobody here yet.")}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}

function EmptyHouses({ names }: { names: string[] }) {
  if (names.length === 0) return null;
  const list =
    names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} or ${names.at(-1)}`;
  return (
    <p className="text-sm text-parchment-dim/60">
      Nobody alive in {list}. Start dragging a card to drop it into one.
    </p>
  );
}
