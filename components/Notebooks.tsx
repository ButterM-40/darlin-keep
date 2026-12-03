"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type DragEvent,
} from "react";
import { ALLOWED_IMAGE_TYPES, MAX_UPLOAD_BYTES, formatBytes } from "@/lib/documents";
import {
  TITLE_MAX,
  imageMarker,
  parseBody,
  plainText,
  removeImageMarker,
  serializeBlocks,
  withoutPending,
  type NoteBlock,
  type NotebookImageView,
  type NotebookView,
} from "@/lib/notebooks";
import { NoteBody, type Caret } from "@/components/NoteBody";

type SaveState = "idle" | "dirty" | "saving" | "saved" | "error" | "stale";

const SAVE_DEBOUNCE_MS = 800;

export function Notebooks({
  characterId,
  initial,
  initialSelected,
}: {
  characterId: string;
  initial: NotebookView[];
  initialSelected: string | null;
}) {
  const [notebooks, setNotebooks] = useState(initial);
  const [selectedId, setSelectedId] = useState(
    initial.some((n) => n.id === initialSelected) ? initialSelected : (initial[0]?.id ?? null),
  );
  const [state, setState] = useState<SaveState>("idle");
  const [message, setMessage] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [adding, setAdding] = useState(false);
  const [uploading, setUploading] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [viewing, setViewing] = useState<NotebookImageView | null>(null);
  const [removingImage, setRemovingImage] = useState<string | null>(null);
  /** Object URLs showing uploads in flight, by their pending id. */
  const [previews, setPreviews] = useState(() => new Map<string, string>());
  const fileInput = useRef<HTMLInputElement>(null);
  const caretRef = useRef<Caret | null>(null);
  const focusRef = useRef<{ textIndex: number; pos: number } | null>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  /** Set when a notebook is added, so its title is ready to type over once it renders. */
  const nameNext = useRef(false);

  // The debounced save fires outside render, so it reads the newest notebooks
  // here rather than capturing a stale closure.
  const latest = useRef(notebooks);
  useEffect(() => {
    latest.current = notebooks;
  }, [notebooks]);
  /** updatedAt each notebook had when this page last saw it from the server. */
  const base = useRef(new Map(initial.map((n) => [n.id, n.updatedAt])));
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingId = useRef<string | null>(null);

  const selected = notebooks.find((n) => n.id === selectedId) ?? null;

  const save = useCallback(async (id: string) => {
    const notebook = latest.current.find((n) => n.id === id);
    if (!notebook) return;
    setState("saving");
    try {
      const response = await fetch(`/api/notebooks/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: notebook.title,
          body: withoutPending(notebook.body),
          baseUpdatedAt: base.current.get(id),
        }),
      });
      if (response.status === 409 || response.status === 413) {
        const body = (await response.json()) as { message?: string };
        setState(response.status === 409 ? "stale" : "error");
        setMessage(body.message ?? "This notebook could not be saved.");
        return;
      }
      if (!response.ok) throw new Error(`Save failed (${response.status})`);

      const saved = (await response.json()) as NotebookView;
      base.current.set(id, saved.updatedAt);
      setNotebooks((list) =>
        list.map((n) => (n.id === id ? { ...n, updatedAt: saved.updatedAt } : n)),
      );
      setState("saved");
      setMessage(null);
    } catch (error) {
      setState("error");
      setMessage(error instanceof Error ? error.message : "Could not save.");
    }
  }, []);

  /** Saves a waiting edit now instead of after the debounce. */
  const flush = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const id = pendingId.current;
    pendingId.current = null;
    if (id) void save(id);
  }, [save]);

  /**
   * Changes one notebook and queues its save. Takes a function of the notebook
   * so that an upload finishing later edits the newest body, not the one it
   * started from.
   */
  function change(
    id: string,
    update: (n: NotebookView) => Partial<Pick<NotebookView, "title" | "body" | "images">>,
  ) {
    if (state === "stale") return;
    // Only one notebook waits on the debounce at a time.
    if (pendingId.current && pendingId.current !== id) flush();
    setNotebooks((list) => list.map((n) => (n.id === id ? { ...n, ...update(n) } : n)));
    setState("dirty");
    if (timer.current) clearTimeout(timer.current);
    pendingId.current = id;
    timer.current = setTimeout(flush, SAVE_DEBOUNCE_MS);
  }

  function edit(patch: Partial<Pick<NotebookView, "title" | "body">>) {
    if (selectedId) change(selectedId, () => patch);
  }

  function select(id: string) {
    if (id === selectedId) return;
    flush();
    caretRef.current = null;
    setSelectedId(id);
    setConfirmingDelete(false);
    setRemovingImage(null);
    setState("idle");
    setMessage(null);
    // Keeps the open notebook in the address, so a reload or shared link lands on it.
    window.history.replaceState(null, "", `?n=${id}`);
  }

  async function add() {
    flush();
    setAdding(true);
    try {
      const response = await fetch(`/api/characters/${characterId}/notebooks`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "Untitled notebook" }),
      });
      if (!response.ok) throw new Error(`Could not add a notebook (${response.status})`);
      const created = (await response.json()) as NotebookView;
      base.current.set(created.id, created.updatedAt);
      setNotebooks((list) => [created, ...list]);
      setSelectedId(created.id);
      setConfirmingDelete(false);
      setState("idle");
      setMessage(null);
      window.history.replaceState(null, "", `?n=${created.id}`);
      nameNext.current = true;
    } catch (error) {
      setState("error");
      setMessage(error instanceof Error ? error.message : "Could not add a notebook.");
    } finally {
      setAdding(false);
    }
  }

  async function remove(id: string) {
    if (pendingId.current === id) {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      pendingId.current = null;
    }
    const rollback = notebooks;
    const rest = notebooks.filter((n) => n.id !== id);
    setNotebooks(rest);
    setSelectedId(rest[0]?.id ?? null);
    setConfirmingDelete(false);
    setState("idle");
    setMessage(null);
    window.history.replaceState(null, "", rest[0] ? `?n=${rest[0].id}` : "?");
    const response = await fetch(`/api/notebooks/${id}`, { method: "DELETE" }).catch(() => null);
    if (!response?.ok) {
      setNotebooks(rollback);
      setSelectedId(id);
      setState("error");
      setMessage("Could not delete that notebook.");
    }
  }

  /** Keeps the images we can show, or says why one was refused. */
  function acceptable(files: File[]): File[] | null {
    const images = files.filter((f) => f.type.startsWith("image/"));
    const refused = images.find(
      (f) => !ALLOWED_IMAGE_TYPES.includes(f.type as (typeof ALLOWED_IMAGE_TYPES)[number]),
    );
    if (refused) {
      setMessage(`${refused.name || "That file"} is not an image we can show. Pick a JPG, PNG, WebP, GIF or AVIF.`);
      return null;
    }
    const tooBig = images.find((f) => f.size > MAX_UPLOAD_BYTES);
    if (tooBig) {
      setMessage(`${tooBig.name} is ${formatBytes(tooBig.size)}. The limit is ${formatBytes(MAX_UPLOAD_BYTES)}.`);
      return null;
    }
    return images.length > 0 ? images : null;
  }

  /**
   * Puts images into the open notebook at the cursor, splitting the text
   * there. Each shows at once from a local preview and uploads behind it.
   */
  function insertFiles(at: Caret, files: File[]) {
    if (!selected || state === "stale") return;
    const images = acceptable(files);
    if (!images) return;
    const id = selected.id;
    const items = images.map((file) => ({
      file,
      localId: `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`,
      url: URL.createObjectURL(file),
    }));

    setPreviews((current) => {
      const next = new Map(current);
      for (const item of items) next.set(item.localId, item.url);
      return next;
    });
    setMessage(null);

    const textCount = parseBody(selected.body).filter((b) => b.kind === "text").length;
    const textIndex = Math.min(at.textIndex, textCount - 1);
    focusRef.current = { textIndex: textIndex + items.length, pos: 0 };
    change(id, (n) => ({
      body: insertMarkers(n.body, { ...at, textIndex }, items.map((i) => i.localId)),
    }));
    for (const item of items) void upload(id, item);
  }

  async function upload(id: string, item: { file: File; localId: string; url: string }) {
    const { file, localId, url } = item;
    setUploading((n) => n + 1);
    try {
      const form = new FormData();
      // A pasted screenshot arrives as "image.png"; give it a name worth keeping.
      const name =
        file.name && file.name !== "image.png"
          ? file.name
          : `pasted-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.${file.type.split("/")[1] ?? "png"}`;
      form.append("images", file, name);
      const [w, h] = await naturalSize(file);
      form.append("sizes", `${w}x${h}`);

      const response = await fetch(`/api/notebooks/${id}/images`, { method: "POST", body: form });
      const body = (await response.json().catch(() => ({}))) as {
        images?: NotebookImageView[];
        error?: string;
      };
      const added = body.images?.[0];
      if (!response.ok || !added) {
        throw new Error(body.error ?? `Could not add the image (${response.status}).`);
      }
      change(id, (n) => ({
        body: n.body.replace(imageMarker("pending", localId), imageMarker("image", added.id)),
        images: [...n.images, added],
      }));
    } catch (error) {
      // The placeholder was never saved, so dropping it needs no save either.
      setNotebooks((list) =>
        list.map((n) =>
          n.id === id ? { ...n, body: removeImageMarker(n.body, "pending", localId) } : n,
        ),
      );
      setMessage(error instanceof Error ? error.message : "Could not add the image.");
    } finally {
      setUploading((n) => n - 1);
      setPreviews((current) => {
        const next = new Map(current);
        next.delete(localId);
        return next;
      });
      URL.revokeObjectURL(url);
    }
  }

  async function removeImage(notebookId: string, imageId: string) {
    setRemovingImage(null);
    if (viewing?.id === imageId) setViewing(null);

    // Leave the cursor where the image was: the end of the text before it.
    const notebook = notebooks.find((n) => n.id === notebookId);
    if (notebook) {
      const blocks = parseBody(notebook.body);
      const at = blocks.findIndex((b) => b.kind === "image" && b.id === imageId);
      const before = blocks[at - 1];
      if (at > 0 && before.kind === "text") {
        const textIndex = blocks.slice(0, at).filter((b) => b.kind === "text").length - 1;
        focusRef.current = { textIndex, pos: before.text.length };
      }
    }

    change(notebookId, (n) => ({
      body: removeImageMarker(n.body, "image", imageId),
      images: n.images.filter((i) => i.id !== imageId),
    }));
    const response = await fetch(`/api/notebooks/${notebookId}/images/${imageId}`, {
      method: "DELETE",
    }).catch(() => null);
    if (!response?.ok) {
      setMessage("The image is out of the notes, but its file could not be deleted.");
    }
  }

  /** The end of the notes, for drops outside them and the button with no cursor placed. */
  function endOfNotes(body: string): Caret {
    const blocks = parseBody(body);
    const last = blocks[blocks.length - 1];
    const length = last.kind === "text" ? last.text.length : 0;
    const textIndex = blocks.filter((b) => b.kind === "text").length - 1;
    return { textIndex, start: length, end: length };
  }

  function onDrop(e: DragEvent) {
    setDragging(false);
    if (!selected || !e.dataTransfer.types.includes("Files")) return;
    e.preventDefault();
    insertFiles(endOfNotes(selected.body), Array.from(e.dataTransfer.files));
  }

  // Close the full-size view with Escape.
  useEffect(() => {
    if (!viewing) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setViewing(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [viewing]);

  useEffect(() => {
    if (!nameNext.current) return;
    nameNext.current = false;
    titleRef.current?.focus();
    titleRef.current?.select();
  }, [selectedId]);

  // Flush a pending edit if the tab is closed mid-keystroke.
  useEffect(() => {
    window.addEventListener("beforeunload", flush);
    return () => {
      window.removeEventListener("beforeunload", flush);
      flush();
    };
  }, [flush]);

  return (
    <div className="grid items-start gap-5 md:grid-cols-[240px_minmax(0,1fr)]">
      <aside className="rounded-xl border border-ink-600/70 bg-ink-800/60 p-3">
        <button
          type="button"
          onClick={add}
          disabled={adding}
          className="w-full rounded-md bg-ember px-3 py-2 text-sm font-medium text-ink-900 hover:bg-ember/90 disabled:opacity-60"
        >
          + Add notebook
        </button>

        {notebooks.length > 0 ? (
          <ul className="mt-3 space-y-1">
            {notebooks.map((n) => (
              <li key={n.id}>
                <button
                  type="button"
                  onClick={() => select(n.id)}
                  className={
                    n.id === selectedId
                      ? "w-full rounded-md border border-ember/70 bg-ink-600/70 px-3 py-2 text-left"
                      : "w-full rounded-md border border-transparent px-3 py-2 text-left hover:bg-ink-700"
                  }
                >
                  <span className="block truncate text-sm text-parchment">
                    {n.title.trim() || "Untitled notebook"}
                  </span>
                  <span className="block truncate text-xs text-parchment-dim/70">
                    {summary(n)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </aside>

      {selected ? (
        <section
          onDragOver={(e) => {
            if (!e.dataTransfer.types.includes("Files")) return;
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
          }}
          onDrop={onDrop}
          className={
            dragging
              ? "relative rounded-xl border border-ember bg-ink-800/60 ring-2 ring-ember/40"
              : "relative rounded-xl border border-ink-600/70 bg-ink-800/60"
          }
        >
          {dragging ? (
            <div className="pointer-events-none absolute inset-x-0 top-0 z-10 rounded-t-xl bg-ember py-2 text-center text-sm font-medium text-ink-900">
              Drop on the notes to put images there, or anywhere else to add them at the end
            </div>
          ) : null}
          <div className="flex flex-wrap items-center gap-3 border-b border-ink-600/60 px-5 py-3 text-sm">
            <SaveBadge state={state} />
            {message ? <span className="text-parchment-dim">{message}</span> : null}
            {state === "stale" ? (
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="rounded-md border border-ember/60 px-2 py-1 text-xs text-ember hover:bg-ember/10"
              >
                Reload
              </button>
            ) : null}
            <span className="ml-auto text-xs text-parchment-dim">
              {wordCount(plainText(selected.body))} words · edited{" "}
              {new Date(selected.updatedAt).toLocaleString("en-GB", {
                dateStyle: "medium",
                timeStyle: "short",
              })}
            </span>
          </div>

          <div className="px-5 pt-4 pb-5">
            <input
              ref={titleRef}
              value={selected.title}
              maxLength={TITLE_MAX}
              onChange={(e) => edit({ title: e.target.value })}
              placeholder="Untitled notebook"
              aria-label="Notebook title"
              className="w-full bg-transparent font-[family-name:var(--font-display)] text-2xl text-parchment outline-none placeholder:text-parchment-dim/40"
            />
            <div className="mt-3 flex flex-wrap items-center gap-3 text-xs">
              <button
                type="button"
                onClick={() => fileInput.current?.click()}
                disabled={state === "stale"}
                className="rounded-md border border-ink-500 px-2.5 py-1 text-parchment hover:border-ember disabled:opacity-50"
              >
                + Image
              </button>
              <input
                ref={fileInput}
                type="file"
                accept={ALLOWED_IMAGE_TYPES.join(",")}
                multiple
                hidden
                onChange={(e) => {
                  const files = Array.from(e.target.files ?? []);
                  e.target.value = "";
                  insertFiles(caretRef.current ?? endOfNotes(selected.body), files);
                }}
              />
              <span className="text-parchment-dim/60">
                {uploading > 0
                  ? `Uploading ${uploading} image${uploading === 1 ? "" : "s"}…`
                  : "Goes in at the cursor. You can also paste or drop images into the notes."}
              </span>
            </div>

            <NoteBody
              body={selected.body}
              images={selected.images}
              previews={previews}
              readOnly={state === "stale"}
              caretRef={caretRef}
              focusRef={focusRef}
              removing={removingImage}
              onTextChange={(textIndex, text) =>
                change(selected.id, (n) => ({ body: replaceText(n.body, textIndex, text) }))
              }
              onInsertFiles={insertFiles}
              onAskRemove={setRemovingImage}
              onCancelRemove={() => setRemovingImage(null)}
              onRemove={(imageId) => removeImage(selected.id, imageId)}
              onView={setViewing}
            />

            <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
              {confirmingDelete ? (
                <>
                  <span className="text-parchment">
                    Delete “{selected.title.trim() || "Untitled notebook"}”? This can’t be undone.
                  </span>
                  <button
                    type="button"
                    onClick={() => remove(selected.id)}
                    className="rounded-md bg-blood px-3 py-1.5 text-parchment hover:bg-blood/85"
                  >
                    Delete
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmingDelete(false)}
                    className="rounded-md border border-ink-500 px-3 py-1.5 text-parchment hover:border-ember"
                  >
                    Cancel
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmingDelete(true)}
                  className="ml-auto text-xs text-parchment-dim/60 hover:text-blood"
                >
                  Delete notebook
                </button>
              )}
            </div>
          </div>
        </section>
      ) : (
        <section className="rounded-xl border border-dashed border-ink-500 p-10 text-center text-sm text-parchment-dim">
          No notebooks yet. Add one for session notes, people met, quests, loot — anything this
          character wants to remember.
        </section>
      )}

      {viewing ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={viewing.fileName}
          onClick={() => setViewing(null)}
          className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-3 bg-ink-900/90 p-6"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={`/api/files/${viewing.fileId}`}
            alt={viewing.fileName}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[85vh] max-w-full rounded-md object-contain shadow-2xl"
          />
          <div className="flex items-center gap-4 text-sm text-parchment-dim">
            <span className="truncate">{viewing.fileName}</span>
            <a
              href={`/api/files/${viewing.fileId}`}
              target="_blank"
              rel="noreferrer"
              onClick={(e) => e.stopPropagation()}
              className="text-ember hover:underline"
            >
              Open original
            </a>
            <button type="button" className="hover:text-parchment">
              Close
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** Swaps the text of one text block (counting text blocks only). */
function replaceText(body: string, textIndex: number, text: string) {
  let seen = -1;
  const blocks = parseBody(body).map((block): NoteBlock => {
    if (block.kind !== "text") return block;
    seen += 1;
    return seen === textIndex ? { kind: "text", text } : block;
  });
  return serializeBlocks(blocks);
}

/**
 * Splits a text block at the cursor and puts placeholders for new images
 * there, replacing any selected text. The image is a line of its own, so one
 * line break either side of it is folded into it.
 */
function insertMarkers(body: string, at: Caret, localIds: string[]) {
  let seen = -1;
  const blocks = parseBody(body).flatMap((block): NoteBlock[] => {
    if (block.kind !== "text") return [block];
    seen += 1;
    if (seen !== at.textIndex) return [block];
    const before = block.text.slice(0, at.start).replace(/\n$/, "");
    const after = block.text.slice(at.end).replace(/^\n/, "");
    return [
      { kind: "text", text: before },
      ...localIds.map((id): NoteBlock => ({ kind: "image", id, pending: true })),
      { kind: "text", text: after },
    ];
  });
  return serializeBlocks(blocks);
}

/** Reads an image's pixel size in the browser, so the server needs no decoder. */
function naturalSize(file: File): Promise<[number, number]> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      resolve([img.naturalWidth, img.naturalHeight]);
      URL.revokeObjectURL(url);
    };
    img.onerror = () => {
      resolve([0, 0]);
      URL.revokeObjectURL(url);
    };
    img.src = url;
  });
}

/** The sidebar line under a title: its first line of notes, then how many images. */
function summary(notebook: NotebookView) {
  const count = notebook.images.length;
  const parts = [firstLine(plainText(notebook.body))];
  if (count > 0) parts.push(`${count} image${count === 1 ? "" : "s"}`);
  return parts.filter(Boolean).join(" · ") || "Empty";
}

function firstLine(text: string) {
  return text.trim().split("\n", 1)[0];
}

function wordCount(text: string) {
  const words = text.trim().match(/\S+/g);
  return words ? words.length : 0;
}

function SaveBadge({ state }: { state: SaveState }) {
  const map: Record<SaveState, { label: string; className: string }> = {
    idle: { label: "Up to date", className: "text-parchment-dim" },
    dirty: { label: "Unsaved changes", className: "text-gold" },
    saving: { label: "Saving…", className: "text-gold" },
    saved: { label: "Saved", className: "text-moss" },
    error: { label: "Save failed", className: "text-blood" },
    stale: { label: "Out of date", className: "text-blood" },
  };
  const { label, className } = map[state];
  return <span className={`font-medium ${className}`}>{label}</span>;
}
