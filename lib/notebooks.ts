import type { Notebook, NotebookImage, StoredFile } from "@/lib/generated/prisma/client";

export const TITLE_MAX = 200;
/** Generous for free-form notes, but stops a runaway paste filling the database. */
export const BODY_MAX = 200_000;

export interface NotebookImageView {
  id: string;
  fileId: string;
  fileName: string;
  width: number | null;
  height: number | null;
}

export interface NotebookView {
  id: string;
  title: string;
  body: string;
  images: NotebookImageView[];
  createdAt: string;
  updatedAt: string;
}

type ImageWithFile = NotebookImage & {
  file: Pick<StoredFile, "fileName" | "width" | "height">;
};

/** The include that loads what toNotebookView needs, oldest image first. */
export const notebookInclude = {
  images: {
    orderBy: { createdAt: "asc" },
    include: { file: { select: { fileName: true, width: true, height: true } } },
  },
} as const;

export function toNotebookImageView(image: ImageWithFile): NotebookImageView {
  return {
    id: image.id,
    fileId: image.fileId,
    fileName: image.file.fileName,
    width: image.file.width,
    height: image.file.height,
  };
}

/*
 * Images sit inline in a notebook's body as a marker on a line of its own:
 *
 *   ...the last line of text
 *   ![](image:<NotebookImage id>)
 *   the next line of text...
 *
 * The body stays plain text, so word counts, previews and the save path need
 * nothing new. While an image uploads, the editor holds its place with a
 * `pending:<local id>` marker, which is never saved.
 *
 * Every marker is exactly `\n![](kind:id)\n`, newlines included, so splitting
 * on it and joining back are exact inverses, even with an image first, last,
 * or two in a row.
 */

export type ImageMarkerKind = "image" | "pending";

export type NoteBlock =
  | { kind: "text"; text: string }
  | { kind: "image"; id: string; pending: boolean };

const MARKER = /\n!\[\]\((image|pending):([A-Za-z0-9_-]+)\)\n/;
const MARKERS = new RegExp(MARKER.source, "g");
const PENDING_MARKERS = /\n!\[\]\(pending:[A-Za-z0-9_-]+\)\n/g;

export function imageMarker(kind: ImageMarkerKind, id: string) {
  return `\n![](${kind}:${id})\n`;
}

/** Text and images in order. Always starts and ends with text, and never has two images without text (maybe empty) between. */
export function parseBody(body: string): NoteBlock[] {
  const parts = body.split(MARKER);
  const blocks: NoteBlock[] = [];
  for (let i = 0; i < parts.length; i += 3) {
    blocks.push({ kind: "text", text: parts[i] });
    if (i + 2 < parts.length) {
      blocks.push({ kind: "image", id: parts[i + 2], pending: parts[i + 1] === "pending" });
    }
  }
  return blocks;
}

/** The inverse of parseBody. Adjacent text blocks are joined as separate lines. */
export function serializeBlocks(blocks: NoteBlock[]): string {
  let out = "";
  let afterText = false;
  for (const block of blocks) {
    if (block.kind === "text") {
      if (afterText) out += "\n";
      out += block.text;
      afterText = true;
    } else {
      out += imageMarker(block.pending ? "pending" : "image", block.id);
      afterText = false;
    }
  }
  return out;
}

/**
 * Takes one image out of the body, joining the text either side of it as two
 * lines, or as one when a side is empty (as between two images), so no stray
 * blank line is left behind.
 */
export function removeImageMarker(body: string, kind: ImageMarkerKind, id: string) {
  const blocks = parseBody(body);
  const at = blocks.findIndex(
    (b) => b.kind === "image" && b.id === id && b.pending === (kind === "pending"),
  );
  if (at < 0) return body;
  const before = blocks[at - 1];
  const after = blocks[at + 1];
  if (before?.kind !== "text" || after?.kind !== "text") return body;
  const text =
    before.text && after.text ? `${before.text}\n${after.text}` : before.text + after.text;
  return serializeBlocks([
    ...blocks.slice(0, at - 1),
    { kind: "text", text },
    ...blocks.slice(at + 2),
  ]);
}

/** What gets saved: the body without placeholders for uploads still in flight. */
export function withoutPending(body: string) {
  return body.replace(PENDING_MARKERS, "\n");
}

/** The body's words alone, for counts and previews. */
export function plainText(body: string) {
  return body.replace(MARKERS, "\n");
}

export function toNotebookView(notebook: Notebook & { images?: ImageWithFile[] }): NotebookView {
  // An image whose marker went missing (a lost save, an edit elsewhere) is put
  // back at the end rather than left invisible.
  let body = notebook.body;
  for (const image of notebook.images ?? []) {
    const marker = imageMarker("image", image.id);
    if (!body.includes(marker)) body += marker;
  }
  return {
    id: notebook.id,
    title: notebook.title,
    body,
    images: (notebook.images ?? []).map(toNotebookImageView),
    createdAt: notebook.createdAt.toISOString(),
    updatedAt: notebook.updatedAt.toISOString(),
  };
}
