"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createHouse } from "@/app/houses/actions";
import type { OwnerOption } from "@/components/WhoAmI";

export function NewHouseForm({
  campaignId,
  owners,
}: {
  campaignId: string;
  owners: OwnerOption[];
}) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [ownerId, setOwnerId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  return (
    <form
      className="rounded-xl border border-ink-600/70 bg-ink-800/40 p-4"
      onSubmit={(event) => {
        event.preventDefault();
        setError(null);
        startTransition(async () => {
          const result = await createHouse(campaignId, name, ownerId || null);
          if (!result.ok) {
            setError(result.error);
            return;
          }
          router.push(`/houses/${result.id}`);
        });
      }}
    >
      <h2 className="mb-3 font-[family-name:var(--font-display)] text-lg text-parchment">
        Found a house
      </h2>
      <div className="flex flex-wrap gap-2">
        <input
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="House name, e.g. House Blackthorn"
          aria-label="House name"
          maxLength={60}
          className="min-w-0 flex-1 rounded-md border border-ink-500 bg-ink-800 px-3 py-2 text-parchment outline-none placeholder:text-parchment-dim/40 focus:border-ember"
        />
        <select
          value={ownerId}
          onChange={(event) => setOwnerId(event.target.value)}
          aria-label="Player"
          className="rounded-md border border-ink-500 bg-ink-800 px-3 py-2 text-parchment outline-none focus:border-ember"
        >
          <option value="">Player…</option>
          {owners.map((owner) => (
            <option key={owner.id} value={owner.id}>
              {owner.name}
            </option>
          ))}
        </select>
        <button
          type="submit"
          disabled={pending || !name.trim()}
          className="rounded-md bg-ember px-4 py-2 text-sm font-medium text-ink-900 hover:bg-ember/90 disabled:opacity-50"
        >
          Found house
        </button>
      </div>
      {error ? <p className="mt-2 text-sm text-blood">{error}</p> : null}
    </form>
  );
}
