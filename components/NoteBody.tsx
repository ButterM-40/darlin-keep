"use client";

import {
  useEffect,
  useLayoutEffect,
  useRef,
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
  type MutableRefObject,
  type TextareaHTMLAttributes,
} from "react";
import { parseBody, type NotebookImageView } from "@/lib/notebooks";

/** Where the cursor is: which text block (counting text blocks only) and the selection in it. */
export interface Caret {
  textIndex: number;
  start: number;
  end: number;
}

/**
 * A notebook's notes with their images in place: each run of text is its own
 * growing textarea, and each image sits between two of them. The parent owns
 * the body string; this only lays it out and reports what the person did.
 */
export function NoteBody({
  body,
  images,
  previews,
  readOnly,
  caretRef,
  focusRef,
  removing,
  onTextChange,
  onInsertFiles,
  onAskRemove,
  onCancelRemove,
  onRemove,
  onView,
}: {
  body: string;
  images: NotebookImageView[];
  /** Local previews for uploads in flight, by pending id. */
  previews: Map<string, string>;
  readOnly: boolean;
  /** Kept up to date with the last place the cursor was, for the toolbar button. */
  caretRef: MutableRefObject<Caret | null>;
  /** Set by the parent before a change; the cursor goes here once it renders. */
  focusRef: MutableRefObject<{ textIndex: number; pos: number } | null>;
  removing: string | null;
  onTextChange: (textIndex: number, text: string) => void;
  onInsertFiles: (at: Caret, files: File[]) => void;
  onAskRemove: (imageId: string) => void;
  onCancelRemove: () => void;
  onRemove: (imageId: string) => void;
  onView: (image: NotebookImageView) => void;
}) {
  const blocks = parseBody(body);
  const textareas = useRef<(HTMLTextAreaElement | null)[]>([]);
  const imageButtons = useRef(new Map<string, HTMLButtonElement | null>());
  const textCount = blocks.filter((b) => b.kind === "text").length;

  useEffect(() => {
    const target = focusRef.current;
    if (!target) return;
    const el = textareas.current[target.textIndex];
    if (!el) return;
    focusRef.current = null;
    el.focus();
    el.setSelectionRange(target.pos, target.pos);
  }, [body, focusRef]);

  function remember(textIndex: number, el: HTMLTextAreaElement) {
    caretRef.current = { textIndex, start: el.selectionStart, end: el.selectionEnd };
  }

  function focusText(textIndex: number, where: "start" | "end") {
    const el = textareas.current[textIndex];
    if (!el) return;
    el.focus();
    const pos = where === "start" ? 0 : el.value.length;
    el.setSelectionRange(pos, pos);
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>, textIndex: number, blockIndex: number) {
    const el = e.currentTarget;
    const collapsed = el.selectionStart === el.selectionEnd;
    const atStart = collapsed && el.selectionStart === 0;
    const atEnd = collapsed && el.selectionEnd === el.value.length;
    const before = blocks[blockIndex - 1];
    const after = blocks[blockIndex + 1];

    if ((e.key === "ArrowUp" || e.key === "ArrowLeft") && atStart && textIndex > 0) {
      e.preventDefault();
      focusText(textIndex - 1, "end");
    } else if ((e.key === "ArrowDown" || e.key === "ArrowRight") && atEnd && textIndex < textCount - 1) {
      e.preventDefault();
      focusText(textIndex + 1, "start");
    } else if (e.key === "Backspace" && atStart && before?.kind === "image" && !readOnly) {
      // Step onto the image instead of reaching through it; a second press asks to remove it.
      e.preventDefault();
      imageButtons.current.get(before.id)?.focus();
    } else if (e.key === "Delete" && atEnd && after?.kind === "image" && !readOnly) {
      e.preventDefault();
      imageButtons.current.get(after.id)?.focus();
    }
  }

  function onPaste(e: ClipboardEvent<HTMLTextAreaElement>, textIndex: number) {
    const files = Array.from(e.clipboardData.files).filter((f) => f.type.startsWith("image/"));
    if (files.length === 0 || readOnly) return;
    e.preventDefault();
    const el = e.currentTarget;
    onInsertFiles({ textIndex, start: el.selectionStart, end: el.selectionEnd }, files);
  }

  /** A drop lands where the cursor is if it is in that box, otherwise at the end of the box. */
  function onDropText(e: DragEvent<HTMLTextAreaElement>, textIndex: number) {
    if (!e.dataTransfer.types.includes("Files") || readOnly) return;
    e.preventDefault();
    e.stopPropagation();
    const el = e.currentTarget;
    const caret =
      caretRef.current?.textIndex === textIndex
        ? caretRef.current
        : { textIndex, start: el.value.length, end: el.value.length };
    onInsertFiles(caret, Array.from(e.dataTransfer.files));
  }

  /** A drop on an image goes just after it. */
  function onDropImage(e: DragEvent, nextTextIndex: number) {
    if (!e.dataTransfer.types.includes("Files") || readOnly) return;
    e.preventDefault();
    e.stopPropagation();
    onInsertFiles({ textIndex: nextTextIndex, start: 0, end: 0 }, Array.from(e.dataTransfer.files));
  }

  // Blocks alternate text, image, text… so a block's place gives its text index.
  return (
    <div
      className="mt-3 min-h-[60vh] cursor-text rounded-md border border-ink-600/70 bg-ink-900/60 p-4 focus-within:border-ember/60"
      onMouseDown={(e) => {
        // Clicking the empty space below the notes puts the cursor at the very end.
        if (e.target === e.currentTarget) {
          e.preventDefault();
          focusText(textCount - 1, "end");
        }
      }}
    >
      {blocks.map((block, blockIndex) => {
        if (block.kind === "text") {
          const i = blockIndex / 2;
          const isLast = i === textCount - 1;
          return (
            <GrowingTextarea
              key={`t${i}`}
              ref={(el) => {
                textareas.current[i] = el;
              }}
              value={block.text}
              readOnly={readOnly}
              onChange={(e) => {
                onTextChange(i, e.target.value);
                remember(i, e.target);
              }}
              onSelect={(e) => remember(i, e.currentTarget)}
              onFocus={(e) => remember(i, e.currentTarget)}
              onKeyDown={(e) => onKeyDown(e, i, blockIndex)}
              onPaste={(e) => onPaste(e, i)}
              onDrop={(e) => onDropText(e, i)}
              placeholder={
                blocks.length === 1 ? "Session notes, NPCs, debts, rumours… paste or drop images anywhere" : undefined
              }
              aria-label={i === 0 ? "Notes" : "Notes, continued"}
              className={`block w-full resize-none overflow-hidden bg-transparent text-[15px] leading-7 text-parchment outline-none placeholder:text-parchment-dim/40 ${isLast ? "min-h-14" : ""}`}
            />
          );
        }

        const nextTextIndex = (blockIndex + 1) / 2;
        const image = block.pending ? null : images.find((im) => im.id === block.id);
        const src = block.pending
          ? previews.get(block.id)
          : image
            ? `/api/files/${image.fileId}`
            : undefined;
        const label = image?.fileName ?? (block.pending ? "Uploading image" : "Missing image");

        return (
          <figure
            key={`${block.pending ? "p" : "i"}:${block.id}`}
            className="group relative my-2 w-fit max-w-full"
            onDragOver={(e) => {
              if (e.dataTransfer.types.includes("Files")) e.preventDefault();
            }}
            onDrop={(e) => onDropImage(e, nextTextIndex)}
          >
            <button
              type="button"
              ref={(el) => {
                imageButtons.current.set(block.id, el);
              }}
              disabled={block.pending}
              onClick={() => image && onView(image)}
              onKeyDown={(e) => {
                if (readOnly) return;
                if (e.key === "Backspace" || e.key === "Delete") {
                  e.preventDefault();
                  onAskRemove(block.id);
                } else if (e.key === "ArrowUp" || e.key === "ArrowLeft") {
                  e.preventDefault();
                  focusText(nextTextIndex - 1, "end");
                } else if (e.key === "ArrowDown" || e.key === "ArrowRight" || e.key === "Enter") {
                  e.preventDefault();
                  focusText(nextTextIndex, "start");
                }
              }}
              aria-label={image ? `View ${image.fileName}` : label}
              className="block max-w-full rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ember"
            >
              {src ? (
                // eslint-disable-next-line @next/next/no-img-element -- served from our own file route
                <img
                  src={src}
                  alt={label}
                  width={image?.width ?? undefined}
                  height={image?.height ?? undefined}
                  className={`h-auto max-h-[480px] w-auto max-w-full rounded-md border border-ink-600/70 object-contain ${block.pending ? "opacity-50" : ""}`}
                />
              ) : (
                <span className="block rounded-md border border-dashed border-ink-500 px-4 py-6 text-sm text-parchment-dim">
                  {label}
                </span>
              )}
            </button>
            {block.pending ? (
              <figcaption className="absolute inset-0 flex items-center justify-center text-sm text-parchment">
                Uploading…
              </figcaption>
            ) : null}

            {!block.pending && !readOnly ? (
              removing === block.id ? (
                <div className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-2 rounded-b-md bg-ink-900/90 p-2 text-xs">
                  <span className="text-parchment">Remove this image?</span>
                  <button
                    type="button"
                    autoFocus
                    onClick={() => onRemove(block.id)}
                    className="rounded bg-blood px-2 py-1 text-parchment hover:bg-blood/85"
                  >
                    Remove
                  </button>
                  <button
                    type="button"
                    onClick={onCancelRemove}
                    className="rounded border border-ink-500 px-2 py-1 text-parchment hover:border-ember"
                  >
                    Keep
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={() => onAskRemove(block.id)}
                  aria-label={`Remove ${label}`}
                  className="absolute top-1.5 right-1.5 rounded-full bg-ink-900/80 px-2 py-0.5 text-xs text-parchment-dim opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 hover:text-blood"
                >
                  ✕
                </button>
              )
            ) : null}
          </figure>
        );
      })}
    </div>
  );
}

/** A textarea as tall as its text, so the notes read as one page rather than a stack of boxes. */
function GrowingTextarea({
  ref,
  value,
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement> & {
  ref: (el: HTMLTextAreaElement | null) => void;
  value: string;
}) {
  const own = useRef<HTMLTextAreaElement | null>(null);

  useLayoutEffect(() => {
    const el = own.current;
    if (!el) return;
    const fit = () => {
      el.style.height = "auto";
      el.style.height = `${el.scrollHeight}px`;
    };
    fit();
    // Wrapping changes with the width, so refit when the column narrows or
    // widens. Height changes are this effect's own doing and are ignored.
    let width = el.clientWidth;
    const observer = new ResizeObserver(() => {
      if (el.clientWidth === width) return;
      width = el.clientWidth;
      fit();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [value]);

  return (
    <textarea
      {...props}
      rows={1}
      value={value}
      ref={(el) => {
        own.current = el;
        ref(el);
      }}
    />
  );
}
