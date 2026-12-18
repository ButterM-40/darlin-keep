"use client";

import Link from "next/link";
import { useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import {
  adjustTreasury,
  deleteHouse,
  releaseMember,
  rollFoundingTreasury,
  swearMember,
  updateHouse,
  type HousePatch,
} from "@/app/houses/actions";
import { useConfirm } from "@/components/ConfirmDialog";
import type { OwnerOption } from "@/components/WhoAmI";
import { BOON_EARNED, houseStats, type Boon, type HouseMember } from "@/lib/houses";
import type { HouseView } from "@/lib/houseStore";
import { STATUS_LABELS } from "@/lib/status";

export interface Candidate {
  id: string;
  displayName: string;
  classLevel: string;
  /** The house they're sworn to in this session, if another. */
  houseName: string | null;
}

type Result = { ok: boolean; error?: string };

// No width here: every use sets its own, so two width classes never fight.
const FIELD =
  "rounded-md border border-ink-500 bg-ink-800 px-2.5 py-1.5 text-parchment outline-none placeholder:text-parchment-dim/40 focus:border-ember";
const BUTTON =
  "rounded-md border border-ink-500 px-3 py-1.5 text-sm text-parchment hover:border-ember disabled:opacity-50";
const PRIMARY =
  "rounded-md bg-ember px-3 py-1.5 text-sm font-medium text-ink-900 hover:bg-ember/90 disabled:opacity-50";
const LABEL = "text-[11px] uppercase tracking-wider text-parchment-dim/70";

function Panel({
  title,
  aside,
  children,
}: {
  title: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="rounded-xl border border-ink-600/70 bg-ink-800/60 p-5">
      <div className="mb-4 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="font-[family-name:var(--font-display)] text-lg text-parchment">{title}</h2>
        {aside ? <div className="ml-auto text-xs text-parchment-dim">{aside}</div> : null}
      </div>
      {children}
    </section>
  );
}

function Tile({
  label,
  children,
  hint,
  wide,
}: {
  label: string;
  children: ReactNode;
  hint?: string;
  wide?: boolean;
}) {
  return (
    <div
      title={hint}
      className={
        "flex flex-col items-center justify-center rounded-lg border border-ink-600/60 bg-ink-900/40 px-3 py-2 text-center" +
        (wide ? " col-span-2" : "")
      }
    >
      <p className={LABEL}>{label}</p>
      <div className="font-[family-name:var(--font-display)] text-2xl leading-tight text-parchment">
        {children}
      </div>
    </div>
  );
}

/**
 * The whole house on one page. Text saves when you leave a box; counters,
 * pickers and silver save as soon as they change. Members come from the
 * server on every save, so the derived numbers never drift.
 */
export function HouseEditor({
  house,
  owners,
  candidates,
}: {
  house: HouseView;
  owners: OwnerOption[];
  candidates: Candidate[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const { confirm, dialog } = useConfirm();

  // Typed fields are held here so a keystroke never waits on the server.
  const [name, setName] = useState(house.name);
  const [words, setWords] = useState(house.words);
  const [virtue, setVirtue] = useState(house.virtue);
  const [taboo, setTaboo] = useState(house.taboo);
  const [notes, setNotes] = useState(house.notes);
  const [honor, setHonor] = useState(house.honor);
  const [shame, setShame] = useState(house.shame);
  const [amount, setAmount] = useState("");
  const [lastRoll, setLastRoll] = useState<string | null>(null);
  const [recruit, setRecruit] = useState("");

  const stats = houseStats(house.members, honor, shame);
  const living = house.members.filter((m) => m.status !== "DEAD");
  const fallen = house.members.filter((m) => m.status === "DEAD");
  const accent = house.owner?.color ?? "var(--color-owner-default)";

  function run(action: () => Promise<Result>, after?: () => void) {
    setError(null);
    setSaved(false);
    startTransition(async () => {
      const result = await action();
      if (!result.ok) {
        setError(result.error ?? "That didn't save. Try again.");
        return;
      }
      setSaved(true);
      after?.();
    });
  }

  function save(patch: HousePatch) {
    run(() => updateHouse(house.id, patch));
  }

  /** Saves a typed field only if it actually changed. */
  function saveText<K extends "name" | "words" | "virtue" | "taboo" | "notes">(
    key: K,
    value: string,
  ) {
    if (value.trim() === house[key]) return;
    save({ [key]: value });
  }

  function counter(value: number, set: (n: number) => void, key: "honor" | "shame") {
    const change = (n: number) => {
      const next = Math.max(0, n);
      set(next);
      save({ [key]: next });
    };
    const step =
      "flex size-7 items-center justify-center rounded-md text-lg text-parchment-dim hover:bg-ink-700 hover:text-ember";
    return (
      <div className="flex items-center gap-1">
        <button
          type="button"
          aria-label={`Less ${key}`}
          onClick={() => change(value - 1)}
          className={step}
        >
          −
        </button>
        <span className="min-w-7">{value}</span>
        <button
          type="button"
          aria-label={`More ${key}`}
          onClick={() => change(value + 1)}
          className={step}
        >
          +
        </button>
      </div>
    );
  }

  function moveSilver(sign: 1 | -1) {
    const n = Math.trunc(Number(amount));
    if (!n || n < 0) return;
    run(
      () => adjustTreasury(house.id, sign * n),
      () => setAmount(""),
    );
  }

  async function remove() {
    const ok = await confirm({
      title: `Delete ${house.name}?`,
      body: (
        <p>
          The house record, boons and treasury go. Its members stay on the session&apos;s roster
          with their sheets.
        </p>
      ),
      confirmLabel: "Delete house",
    });
    if (!ok) return;
    run(
      () => deleteHouse(house.id),
      () => router.push("/houses"),
    );
  }

  const memberSelect = (value: string | null, key: "headId" | "keeperId", label: string) => (
    <select
      aria-label={label}
      value={value ?? ""}
      onChange={(event) => save({ [key]: event.target.value || null })}
      className={FIELD + " mt-1 block w-full"}
    >
      <option value="">— nobody —</option>
      {living.map((m) => (
        <option key={m.id} value={m.id}>
          {m.displayName}
        </option>
      ))}
    </select>
  );

  return (
    <div className="space-y-6">
      {dialog}

      {/* Banner: name, words, player */}
      <section className="relative overflow-hidden rounded-xl border border-ink-600/70 bg-ink-800/60 p-5 pl-7">
        <span
          aria-hidden
          className="absolute inset-y-0 left-0 w-1.5"
          style={{ background: accent }}
        />
        <div className="flex flex-wrap items-start gap-4">
          <div className="min-w-0 flex-1">
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              onBlur={() => saveText("name", name)}
              aria-label="House name"
              maxLength={60}
              className="block w-full rounded-md border border-transparent bg-transparent px-1 font-[family-name:var(--font-display)] text-3xl text-parchment outline-none hover:border-ink-600 focus:border-ember"
            />
            <input
              value={words}
              onChange={(event) => setWords(event.target.value)}
              onBlur={() => saveText("words", words)}
              placeholder="Add the house words…"
              aria-label="House words"
              maxLength={200}
              className="mt-1 block w-full rounded-md border border-transparent bg-transparent px-1 text-base italic text-gold outline-none placeholder:text-parchment-dim/40 hover:border-ink-600 focus:border-ember"
            />
          </div>
          <div className="flex items-center gap-2">
            <label className="flex items-center gap-2 text-sm text-parchment-dim">
              Player
              <select
                value={house.owner?.id ?? ""}
                onChange={(event) => save({ ownerId: event.target.value || null })}
                className={FIELD + " py-1"}
              >
                <option value="">—</option>
                {owners.map((owner) => (
                  <option key={owner.id} value={owner.id}>
                    {owner.name}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              onClick={() => void remove()}
              className="rounded-md px-2 py-1 text-sm text-parchment-dim/60 hover:text-blood"
            >
              Delete
            </button>
          </div>
        </div>

        {/* House record */}
        <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
          <Tile label="Rank" hint="(Strength + Honor − Shame) ÷ 5, rounded down">
            <span className="text-gold">{stats.rank}</span>
          </Tile>
          <Tile label="Strength" hint="Sum of living members' levels">
            {stats.strength}
          </Tile>
          <Tile label="Honor">{counter(honor, setHonor, "honor")}</Tile>
          <Tile label="Shame">{counter(shame, setShame, "shame")}</Tile>
          <Tile label="Living" hint="Headcount against capacity (5 + Rank)">
            <span className={stats.living > stats.capacity ? "text-blood" : undefined}>
              {stats.living}
              <span className="text-base text-parchment-dim">/{stats.capacity}</span>
            </span>
          </Tile>
          <Tile label="Boons" hint="Active boons: 1 + Rank">
            {Math.min(house.boons.length, stats.boonSlots)}
            <span className="text-base text-parchment-dim">/{stats.boonSlots}</span>
          </Tile>
          <Tile label="Treasury">
            <span className="text-gold">
              {house.treasury.toLocaleString()}
              <span className="ml-1 text-sm text-parchment-dim">sp</span>
            </span>
          </Tile>
        </div>
        {stats.living > stats.capacity ? (
          <p className="mt-2 text-xs text-blood">
            Over capacity: at Rank {stats.rank} the house holds {stats.capacity} living members.
          </p>
        ) : null}
      </section>

      <p className="-my-3 h-5 text-sm" aria-live="polite">
        {error ? (
          <span className="text-blood">{error}</span>
        ) : pending ? (
          <span className="text-parchment-dim">Saving…</span>
        ) : saved ? (
          <span className="text-moss">Saved</span>
        ) : null}
      </p>

      <div className="grid items-start gap-6 lg:grid-cols-[2fr_3fr]">
        <div className="space-y-6">
          <Panel title="Charter">
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block text-sm text-parchment-dim">
                Head of house
                {memberSelect(house.headId, "headId", "Head of house")}
              </label>
              <label className="block text-sm text-parchment-dim">
                Keeper of the keys
                {memberSelect(house.keeperId, "keeperId", "Keeper of the keys")}
              </label>
              <label className="block text-sm text-parchment-dim">
                Virtue
                <input
                  value={virtue}
                  onChange={(event) => setVirtue(event.target.value)}
                  onBlur={() => saveText("virtue", virtue)}
                  placeholder="Loyalty"
                  maxLength={80}
                  className={FIELD + " mt-1 block w-full"}
                />
              </label>
              <label className="block text-sm text-parchment-dim">
                Taboo
                <input
                  value={taboo}
                  onChange={(event) => setTaboo(event.target.value)}
                  onBlur={() => saveText("taboo", taboo)}
                  placeholder="Abandoning kin"
                  maxLength={80}
                  className={FIELD + " mt-1 block w-full"}
                />
              </label>
            </div>
          </Panel>

          <Panel title="Treasury" aside="Shared stores">
            <form
              className="flex flex-wrap gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                moveSilver(1);
              }}
            >
              <input
                type="number"
                min={1}
                inputMode="numeric"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                placeholder="Amount in sp"
                aria-label="Silver amount"
                className={FIELD + " w-36"}
              />
              <button type="submit" disabled={pending || !amount} className={BUTTON}>
                + Deposit
              </button>
              <button
                type="button"
                disabled={pending || !amount}
                onClick={() => moveSilver(-1)}
                className={BUTTON}
              >
                − Spend
              </button>
            </form>
            {house.treasury === 0 ? (
              <button
                type="button"
                disabled={pending}
                onClick={() =>
                  run(async () => {
                    const result = await rollFoundingTreasury(house.id);
                    if (result.ok) {
                      setLastRoll(`${result.dice.join(" + ")} = ${result.silver / 30}, × 30`);
                    }
                    return result;
                  })
                }
                className={BUTTON + " mt-3"}
                title="Roll 5d10 × 30 sp, once, at founding"
              >
                🎲 Roll founding silver (5d10 × 30)
              </button>
            ) : null}
            {lastRoll ? (
              <p className="mt-2 text-xs text-parchment-dim">
                Rolled {lastRoll} = {house.treasury.toLocaleString()} sp
              </p>
            ) : null}
          </Panel>
        </div>

        <BoonList
          boons={house.boons}
          slots={stats.boonSlots}
          pending={pending}
          onSave={(boons, after) => run(() => updateHouse(house.id, { boons }), after)}
        />
      </div>

      <Panel
        title="Sworn members"
        aside={`Strength ${stats.strength} · Living ${stats.living}/${stats.capacity}`}
      >
        {living.length === 0 ? (
          <p className="mb-4 text-sm text-parchment-dim/60">Nobody has sworn to this house yet.</p>
        ) : (
          <ul className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {living.map((member) => (
              <MemberCard
                key={member.id}
                member={member}
                role={
                  [
                    member.id === house.headId ? "Head of house" : null,
                    member.id === house.keeperId ? "Keeper of the keys" : null,
                  ]
                    .filter(Boolean)
                    .join(" · ") || null
                }
                onRelease={() => run(() => releaseMember(house.id, member.id))}
              />
            ))}
          </ul>
        )}

        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (recruit)
              run(
                () => swearMember(house.id, recruit),
                () => setRecruit(""),
              );
          }}
        >
          {candidates.length ? (
            <>
              <select
                value={recruit}
                onChange={(event) => setRecruit(event.target.value)}
                aria-label="Character to swear in"
                className={FIELD + " w-full max-w-sm"}
              >
                <option value="">Swear in someone from this session…</option>
                {candidates.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.displayName}
                    {c.classLevel ? ` — ${c.classLevel}` : ""}
                    {c.houseName ? ` (leaves ${c.houseName})` : ""}
                  </option>
                ))}
              </select>
              <button type="submit" disabled={pending || !recruit} className={PRIMARY}>
                Swear in
              </button>
            </>
          ) : (
            <p className="text-sm text-parchment-dim">
              Everyone on this session&apos;s roster is already sworn here.
            </p>
          )}
          <span className="text-sm text-parchment-dim/70">
            Not on the roster yet?{" "}
            <Link href="/" className="text-ember hover:underline">
              Bring them in
            </Link>{" "}
            or{" "}
            <Link href="/characters/new" className="text-ember hover:underline">
              make a new character
            </Link>
            .
          </span>
        </form>
      </Panel>

      <Panel
        title="Roll of the fallen"
        aside="Marked Dead on the roster. Their levels leave Strength."
      >
        {fallen.length === 0 ? (
          <p className="text-sm italic text-parchment-dim/60">None. Yet.</p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {fallen.map((member) => (
              <MemberCard
                key={member.id}
                member={member}
                role={null}
                onRelease={() => run(() => releaseMember(house.id, member.id))}
              />
            ))}
          </ul>
        )}
      </Panel>

      <Panel title="Notes" aside="Heirlooms, debts, retainers, anything else">
        <textarea
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
          onBlur={() => saveText("notes", notes)}
          rows={4}
          maxLength={5000}
          placeholder="Heirloom — The Widowmaker. Grandfather Edmund's battered battle axe."
          className={FIELD + " block w-full resize-y text-sm"}
        />
      </Panel>
    </div>
  );
}

const BLANK_BOON: Boon = { earned: "", name: "", effect: "" };

/**
 * Boons read as cards; one at a time opens into a small form. The first
 * `slots` are in force, the rest wait for the house to rise in Rank.
 */
function BoonList({
  boons,
  slots,
  pending,
  onSave,
}: {
  boons: Boon[];
  slots: number;
  pending: boolean;
  onSave: (boons: Boon[], after: () => void) => void;
}) {
  /** Index being edited, or "new". */
  const [editing, setEditing] = useState<number | "new" | null>(null);
  const [draft, setDraft] = useState<Boon>(BLANK_BOON);

  function open(index: number | "new") {
    setEditing(index);
    setDraft(
      index === "new"
        ? {
            ...BLANK_BOON,
            earned: boons.length === 0 ? "Founding" : `Rank ${Math.min(boons.length, 5)}`,
          }
        : boons[index],
    );
  }

  function commit() {
    if (!draft.name.trim() && !draft.effect.trim()) return;
    const next =
      editing === "new" ? [...boons, draft] : boons.map((b, i) => (i === editing ? draft : b));
    onSave(next, () => setEditing(null));
  }

  const form = (
    <form
      className="space-y-2 rounded-lg border border-ember/50 bg-ink-900/50 p-3"
      onSubmit={(event) => {
        event.preventDefault();
        commit();
      }}
    >
      <div className="flex flex-wrap gap-2">
        <select
          aria-label="Earned"
          value={draft.earned}
          onChange={(event) => setDraft({ ...draft, earned: event.target.value })}
          className={FIELD + " w-32"}
        >
          <option value="">Earned…</option>
          {BOON_EARNED.map((e) => (
            <option key={e} value={e}>
              {e}
            </option>
          ))}
        </select>
        <input
          autoFocus
          value={draft.name}
          onChange={(event) => setDraft({ ...draft, name: event.target.value })}
          placeholder="Boon, e.g. House Training — Search"
          aria-label="Boon name"
          maxLength={80}
          className={FIELD + " min-w-0 flex-1"}
        />
      </div>
      <textarea
        value={draft.effect}
        onChange={(event) => setDraft({ ...draft, effect: event.target.value })}
        placeholder="Choice / effect, e.g. All members receive 1 practice XP in Search."
        aria-label="Effect"
        rows={2}
        maxLength={500}
        className={FIELD + " block w-full resize-y text-sm"}
      />
      <div className="flex justify-end gap-2">
        <button
          type="button"
          onClick={() => setEditing(null)}
          className="rounded-md px-3 py-1.5 text-sm text-parchment-dim hover:text-parchment"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={pending || (!draft.name.trim() && !draft.effect.trim())}
          className={PRIMARY}
        >
          {editing === "new" ? "Add boon" : "Save"}
        </button>
      </div>
    </form>
  );

  return (
    <Panel
      title="House boons"
      aside={`${Math.min(boons.length, slots)} of ${slots} active through Rank`}
    >
      {boons.length === 0 && editing !== "new" ? (
        <p className="mb-4 text-sm text-parchment-dim/60">
          No boons yet. A house starts with one at founding and gains a slot each Rank.
        </p>
      ) : null}

      <ul className="space-y-3">
        {boons.map((boon, index) => {
          if (editing === index) return <li key={index}>{form}</li>;
          const active = index < slots;
          return (
            <li
              key={index}
              className={
                "group rounded-lg border px-4 py-3 " +
                (active
                  ? "border-ink-600/70 bg-ink-900/40"
                  : "border-dashed border-ink-600/60 bg-transparent opacity-60")
              }
            >
              <div className="flex items-start gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    {boon.earned ? (
                      <span className="rounded-full bg-gold/15 px-2 py-0.5 text-[11px] text-gold">
                        {boon.earned}
                      </span>
                    ) : null}
                    <p className="font-[family-name:var(--font-display)] text-parchment">
                      {boon.name || <span className="italic text-parchment-dim">Unnamed boon</span>}
                    </p>
                    {active ? null : (
                      <span className="text-[11px] text-parchment-dim">
                        inactive until higher Rank
                      </span>
                    )}
                  </div>
                  {boon.effect ? (
                    <p className="mt-1 text-sm whitespace-pre-line text-parchment-dim">
                      {boon.effect}
                    </p>
                  ) : null}
                </div>
                <div className="flex shrink-0 gap-1 opacity-60 transition group-hover:opacity-100">
                  <button
                    type="button"
                    onClick={() => open(index)}
                    disabled={editing !== null}
                    className="rounded-md px-2 py-1 text-xs text-parchment-dim hover:text-parchment disabled:opacity-40"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    disabled={pending || editing !== null}
                    onClick={() =>
                      onSave(
                        boons.filter((_, i) => i !== index),
                        () => {},
                      )
                    }
                    className="rounded-md px-2 py-1 text-xs text-parchment-dim hover:text-blood disabled:opacity-40"
                  >
                    Remove
                  </button>
                </div>
              </div>
            </li>
          );
        })}
        {editing === "new" ? <li>{form}</li> : null}
      </ul>

      {editing === null ? (
        <button type="button" onClick={() => open("new")} className={BUTTON + " mt-4"}>
          + Add boon
        </button>
      ) : null}
    </Panel>
  );
}

function MemberCard({
  member,
  role,
  onRelease,
}: {
  member: HouseMember;
  role: string | null;
  onRelease: () => void;
}) {
  const accent = member.owner.color ?? "var(--color-owner-default)";
  const dead = member.status === "DEAD";

  return (
    <li
      className={
        "group relative flex items-center gap-3 rounded-xl border border-ink-600/70 bg-ink-900/30 p-3 pl-4 transition hover:border-ember/40" +
        (dead ? " opacity-70" : "")
      }
    >
      <span
        aria-hidden
        className="absolute top-3 bottom-3 left-0 w-1 rounded-full"
        style={{ background: accent }}
      />
      {member.portraitFileId ? (
        // eslint-disable-next-line @next/next/no-img-element -- served from our own file route
        <img
          src={`/api/files/${member.portraitFileId}`}
          alt=""
          className={"size-11 shrink-0 rounded-md object-cover" + (dead ? " grayscale" : "")}
        />
      ) : null}
      <Link href={`/characters/${member.id}`} className="min-w-0 flex-1">
        <p className="truncate font-[family-name:var(--font-display)] text-parchment hover:text-ember">
          {dead ? "✝ " : ""}
          {member.displayName}
        </p>
        <p className="truncate text-xs text-parchment-dim">
          {member.classLevel || `Level ${member.level}`} · {STATUS_LABELS[member.status]} ·{" "}
          {member.owner.name}
        </p>
        {role ? <p className="truncate text-xs text-gold">{role}</p> : null}
      </Link>
      <button
        type="button"
        onClick={onRelease}
        title="Release from the house. They stay on the roster."
        className="shrink-0 rounded-md px-1.5 py-1 text-xs text-parchment-dim/40 opacity-0 transition hover:text-blood focus:opacity-100 group-hover:opacity-100"
      >
        Release
      </button>
    </li>
  );
}
