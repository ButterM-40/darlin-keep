"use client";

import { useState, useTransition } from "react";
import {
  createCampaign,
  deleteCampaign,
  makeDefaultSession,
  renameCampaign,
  setSessionPassword,
  switchCampaign,
} from "@/app/sessions/actions";
import { useConfirm } from "@/components/ConfirmDialog";
import { UnlockForm } from "@/components/SessionLock";

interface SessionRow {
  id: string;
  name: string;
  private: boolean;
  /** Private and this browser hasn't given the password. */
  locked: boolean;
  characters: number;
  houses: number;
  documents: number;
}

function plural(n: number, word: string) {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

const INPUT =
  "min-w-0 flex-1 rounded-md border border-ink-500 bg-ink-800 px-2 py-1 text-parchment outline-none placeholder:text-parchment-dim/40 focus:border-ember";
const QUIET = "rounded-md px-2 py-1 text-sm text-parchment-dim hover:text-parchment";

export function SessionManager({
  sessions,
  currentId,
  defaultId,
}: {
  sessions: SessionRow[];
  currentId: string;
  defaultId: string | null;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const [needsPassword, setNeedsPassword] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  /** Which row is being edited, and how. */
  const [editing, setEditing] = useState<{ id: string; what: "name" | "password" } | null>(null);
  const [draft, setDraft] = useState("");
  /** The current password, asked for before a private session's can change. */
  const [currentPassword, setCurrentPassword] = useState("");
  const { confirm, dialog } = useConfirm();

  function run(action: () => Promise<{ ok: boolean; error?: string } | void>, after?: () => void) {
    setError(null);
    startTransition(async () => {
      const result = await action();
      if (result && !result.ok) {
        setError(result.error ?? "That didn't work. Try again.");
        return;
      }
      after?.();
    });
  }

  async function remove(session: SessionRow) {
    const ok = await confirm({
      title: `Delete ${session.name}?`,
      body: (
        <>
          {session.characters ? (
            <p>
              {plural(session.characters, "character")} will leave its roster. Their sheets are
              kept.
            </p>
          ) : null}
          {session.houses ? <p>{plural(session.houses, "house")} will be deleted.</p> : null}
          {session.documents ? (
            <p>{plural(session.documents, "document")} will be shared with every session.</p>
          ) : null}
        </>
      ),
      confirmLabel: "Delete session",
    });
    if (ok) run(() => deleteCampaign(session.id));
  }

  return (
    <div className="space-y-6">
      {dialog}
      <ul className="divide-y divide-ink-600/60 rounded-xl border border-ink-600/70 bg-ink-800/60">
        {sessions.map((session) => {
          const current = session.id === currentId;
          const isDefault = session.id === defaultId;
          const edit = editing?.id === session.id ? editing.what : null;

          return (
            <li key={session.id} className="flex flex-wrap items-center gap-3 p-4">
              {edit ? (
                <form
                  className="flex min-w-0 flex-1 flex-wrap gap-2"
                  onSubmit={(event) => {
                    event.preventDefault();
                    run(
                      () =>
                        edit === "name"
                          ? renameCampaign(session.id, draft)
                          : setSessionPassword(session.id, currentPassword, draft),
                      () => setEditing(null),
                    );
                  }}
                >
                  {edit === "password" && session.private ? (
                    <input
                      autoFocus
                      type="password"
                      value={currentPassword}
                      onChange={(event) => setCurrentPassword(event.target.value)}
                      aria-label="Current password"
                      placeholder="Current password"
                      autoComplete="current-password"
                      maxLength={200}
                      className={INPUT}
                    />
                  ) : null}
                  <input
                    autoFocus={!(edit === "password" && session.private)}
                    type={edit === "password" ? "password" : "text"}
                    autoComplete={edit === "password" ? "new-password" : undefined}
                    value={draft}
                    onChange={(event) => setDraft(event.target.value)}
                    aria-label={edit === "name" ? "Session name" : "New password"}
                    placeholder={
                      edit === "password"
                        ? session.private
                          ? "New password, or empty to make it open"
                          : "Password"
                        : undefined
                    }
                    maxLength={edit === "name" ? 60 : 200}
                    className={INPUT}
                  />
                  <button
                    type="submit"
                    disabled={
                      pending || (edit === "password" && session.private && !currentPassword)
                    }
                    className="rounded-md bg-ember px-3 py-1 text-sm font-medium text-ink-900 disabled:opacity-50"
                  >
                    {edit === "password" && !draft.trim() && session.private
                      ? "Remove password"
                      : "Save"}
                  </button>
                  <button type="button" onClick={() => setEditing(null)} className={QUIET}>
                    Cancel
                  </button>
                </form>
              ) : (
                <>
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-2 font-[family-name:var(--font-display)] text-lg text-parchment">
                      <span className="truncate">
                        {session.private ? (
                          <span aria-label="Private" title="Needs a password">
                            🔒{" "}
                          </span>
                        ) : null}
                        {session.name}
                      </span>
                      {current ? (
                        <span className="rounded-full bg-gold/15 px-2 py-0.5 font-sans text-[11px] text-gold">
                          Active here
                        </span>
                      ) : null}
                      {isDefault ? (
                        <span className="rounded-full bg-ember/15 px-2 py-0.5 font-sans text-[11px] text-ember">
                          ★ Default for everyone
                        </span>
                      ) : null}
                    </p>
                    <p className="text-xs text-parchment-dim">
                      {session.locked
                        ? "Private. Enter the password to see inside."
                        : `${plural(session.characters, "character")} · ${plural(session.houses, "house")} · ${plural(session.documents, "document")}`}
                    </p>
                  </div>

                  {current ? null : (
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => run(() => switchCampaign(session.id))}
                      className="rounded-md border border-ink-500 px-3 py-1 text-sm text-parchment hover:border-ember disabled:opacity-50"
                    >
                      Switch to
                    </button>
                  )}
                  {isDefault ? null : (
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => run(() => makeDefaultSession(session.id))}
                      title="Everyone opening the site lands on this session"
                      className={QUIET}
                    >
                      Make default
                    </button>
                  )}
                  {session.locked ? null : (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setEditing({ id: session.id, what: "name" });
                          setDraft(session.name);
                        }}
                        className={QUIET}
                      >
                        Rename
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditing({ id: session.id, what: "password" });
                          setDraft("");
                          setCurrentPassword("");
                        }}
                        className={QUIET}
                      >
                        {session.private ? "Password" : "Add password"}
                      </button>
                      {sessions.length > 1 ? (
                        <button
                          type="button"
                          disabled={pending}
                          onClick={() => void remove(session)}
                          className="rounded-md px-2 py-1 text-sm text-parchment-dim/60 hover:text-blood disabled:opacity-50"
                        >
                          Delete
                        </button>
                      ) : null}
                    </>
                  )}
                  {session.locked ? (
                    <div className="basis-full">
                      <UnlockForm sessionId={session.id} compact />
                    </div>
                  ) : null}
                </>
              )}
            </li>
          );
        })}
      </ul>

      <form
        className="space-y-3 rounded-xl border border-ink-600/70 bg-ink-800/40 p-4"
        onSubmit={(event) => {
          event.preventDefault();
          run(
            () => createCampaign(newName, needsPassword ? newPassword : ""),
            () => {
              setNewName("");
              setNewPassword("");
              setNeedsPassword(false);
            },
          );
        }}
      >
        <div className="flex gap-2">
          <input
            value={newName}
            onChange={(event) => setNewName(event.target.value)}
            placeholder="New session, e.g. The Sunless Road"
            aria-label="New session name"
            maxLength={60}
            className="min-w-0 flex-1 rounded-md border border-ink-500 bg-ink-800 px-3 py-2 text-parchment outline-none placeholder:text-parchment-dim/40 focus:border-ember"
          />
          <button
            type="submit"
            disabled={pending || !newName.trim() || (needsPassword && !newPassword.trim())}
            className="rounded-md bg-ember px-4 py-2 text-sm font-medium text-ink-900 hover:bg-ember/90 disabled:opacity-50"
          >
            Start session
          </button>
        </div>
        <label className="flex items-center gap-2 text-sm text-parchment-dim">
          <input
            type="checkbox"
            checked={needsPassword}
            onChange={(event) => setNeedsPassword(event.target.checked)}
            className="accent-ember"
          />
          Requires a password (keep what&apos;s inside private)
        </label>
        {needsPassword ? (
          <input
            type="password"
            value={newPassword}
            onChange={(event) => setNewPassword(event.target.value)}
            placeholder="Password"
            aria-label="Session password"
            maxLength={200}
            className="w-full rounded-md border border-ink-500 bg-ink-800 px-3 py-2 text-parchment outline-none placeholder:text-parchment-dim/40 focus:border-ember"
          />
        ) : null}
      </form>

      {error ? <p className="text-sm text-blood">{error}</p> : null}
    </div>
  );
}
