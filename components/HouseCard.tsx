import Link from "next/link";
import { houseStats } from "@/lib/houses";
import type { HouseView } from "@/lib/houseStore";

/** Tabs across the top of the houses pages: everyone, or one house at a time. */
export function HouseTabs({
  houses,
  currentId,
}: {
  houses: { id: string; name: string }[];
  currentId: string | null;
}) {
  const tab = (active: boolean) =>
    "shrink-0 rounded-t-md border-b-2 px-3 py-2 text-sm transition " +
    (active
      ? "border-ember text-parchment"
      : "border-transparent text-parchment-dim hover:text-parchment");

  return (
    <nav className="mb-6 flex gap-1 overflow-x-auto border-b border-ink-600/70" aria-label="Houses">
      <Link href="/houses" className={tab(currentId === null)}>
        All houses
      </Link>
      {houses.map((house) => (
        <Link key={house.id} href={`/houses/${house.id}`} className={tab(house.id === currentId)}>
          {house.name}
        </Link>
      ))}
    </nav>
  );
}

export function Stat({
  label,
  value,
  hint,
}: {
  label: string;
  value: string | number;
  hint?: string;
}) {
  return (
    <div
      className="rounded-lg border border-ink-600/60 bg-ink-900/40 px-2 py-1.5 text-center"
      title={hint}
    >
      <p className="text-[10px] uppercase tracking-wider text-parchment-dim/70">{label}</p>
      <p className="font-[family-name:var(--font-display)] text-lg text-parchment">{value}</p>
    </div>
  );
}

/** One house at a glance, for the all-houses page. The whole card opens it. */
export function HouseCard({ house }: { house: HouseView }) {
  const stats = houseStats(house.members, house.honor, house.shame);
  const nameOf = (id: string | null) => house.members.find((m) => m.id === id)?.displayName;
  const head = nameOf(house.headId);
  const keeper = nameOf(house.keeperId);
  const accent = house.owner?.color ?? "var(--color-owner-default)";

  return (
    <li className="relative">
      <Link
        href={`/houses/${house.id}`}
        className="flex h-full flex-col rounded-xl border border-ink-600/70 bg-ink-800/60 p-5 pl-6 transition hover:border-ember/50"
      >
        <span
          aria-hidden
          className="absolute top-4 bottom-4 left-0 w-1 rounded-full"
          style={{ background: accent }}
        />
        <div className="flex items-start gap-2">
          <h2 className="min-w-0 flex-1 font-[family-name:var(--font-display)] text-xl text-parchment">
            {house.name}
          </h2>
          {house.owner ? (
            <span
              className="shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium text-ink-900"
              style={{ background: accent }}
            >
              {house.owner.name}
            </span>
          ) : null}
        </div>
        {house.words ? <p className="mt-0.5 text-sm italic text-gold/90">“{house.words}”</p> : null}

        <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-sm">
          <dt className="text-parchment-dim">Head</dt>
          <dd className="truncate text-parchment">{head ?? "—"}</dd>
          <dt className="text-parchment-dim">Virtue</dt>
          <dd className="truncate text-parchment">{house.virtue || "—"}</dd>
          <dt className="text-parchment-dim">Taboo</dt>
          <dd className="truncate text-parchment">{house.taboo || "—"}</dd>
        </dl>

        <div className="mt-4 grid grid-cols-4 gap-2">
          <Stat label="Rank" value={stats.rank} />
          <Stat label="Strength" value={stats.strength} />
          <Stat label="Honor" value={house.honor} />
          <Stat label="Shame" value={house.shame} />
        </div>

        <div className="mt-3 flex flex-wrap items-baseline gap-x-4 gap-y-1 text-sm">
          <span className="text-parchment-dim">
            Living{" "}
            <span className={stats.living > stats.capacity ? "text-blood" : "text-parchment"}>
              {stats.living}/{stats.capacity}
            </span>
          </span>
          <span className="text-parchment-dim">
            Treasury <span className="text-gold">{house.treasury.toLocaleString()} sp</span>
          </span>
          {keeper ? (
            <span className="text-parchment-dim">
              Keys <span className="text-parchment">{keeper}</span>
            </span>
          ) : null}
        </div>

        {house.boons.length ? (
          <p className="mt-3 text-xs text-parchment-dim">
            <span className="text-parchment-dim/70">Boons: </span>
            {house.boons
              .slice(0, stats.boonSlots)
              .map((b) => b.name || b.earned)
              .join(" · ")}
          </p>
        ) : null}
      </Link>
    </li>
  );
}
