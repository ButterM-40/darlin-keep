"use client";

import { useState, useTransition } from "react";
import { unlockSession } from "@/app/sessions/actions";

/** Password box for a private session. Once right, the browser remembers it. */
export function UnlockForm({ sessionId, compact }: { sessionId: string; compact?: boolean }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  return (
    <form
      className={compact ? "space-y-1" : "space-y-2"}
      onSubmit={(event) => {
        event.preventDefault();
        setError(null);
        startTransition(async () => {
          const result = await unlockSession(sessionId, password);
          if (!result.ok) setError(result.error);
        });
      }}
    >
      <div className="flex gap-2">
        <input
          type="password"
          autoFocus={!compact}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          placeholder="Password"
          aria-label="Session password"
          className="min-w-0 flex-1 rounded-md border border-ink-500 bg-ink-800 px-3 py-1.5 text-parchment outline-none placeholder:text-parchment-dim/40 focus:border-ember"
        />
        <button
          type="submit"
          disabled={pending || !password}
          className="rounded-md bg-ember px-4 py-1.5 text-sm font-medium text-ink-900 hover:bg-ember/90 disabled:opacity-50"
        >
          Unlock
        </button>
      </div>
      {error ? <p className="text-sm text-blood">{error}</p> : null}
    </form>
  );
}

/** Stands in for a page whose session is private and not yet unlocked here. */
export function SessionLocked({ sessionId, name }: { sessionId: string; name: string }) {
  return (
    <div className="mx-auto max-w-md rounded-xl border border-ink-600/70 bg-ink-800/50 p-8 text-center">
      <p aria-hidden className="text-3xl">
        🔒
      </p>
      <h1 className="mt-2 font-[family-name:var(--font-display)] text-2xl text-parchment">
        {name} is private
      </h1>
      <p className="mt-2 mb-5 text-sm text-parchment-dim">
        Enter the session password to see its roster, houses and documents. This browser will
        remember it.
      </p>
      <div className="text-left">
        <UnlockForm sessionId={sessionId} />
      </div>
      <p className="mt-5 text-xs text-parchment-dim/70">
        Or pick another session from the menu at the top.
      </p>
    </div>
  );
}

/** For something opened by link that lives only in private sessions. */
export function PrivateNotice() {
  return (
    <div className="mx-auto max-w-md rounded-xl border border-ink-600/70 bg-ink-800/50 p-8 text-center">
      <p aria-hidden className="text-3xl">
        🔒
      </p>
      <h1 className="mt-2 font-[family-name:var(--font-display)] text-2xl text-parchment">
        This belongs to a private session
      </h1>
      <p className="mt-2 text-sm text-parchment-dim">
        Switch to that session and enter its password to open it.
      </p>
    </div>
  );
}
