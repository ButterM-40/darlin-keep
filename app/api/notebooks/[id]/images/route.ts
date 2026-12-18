import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { ALLOWED_IMAGE_TYPES, MAX_UPLOAD_BYTES, formatBytes } from "@/lib/documents";
import { toNotebookImageView } from "@/lib/notebooks";
import { putFile } from "@/lib/storage";
import { notebookHidden } from "@/lib/campaigns";

/**
 * Adds one or more images to a notebook. Like a portrait, an image is not a
 * text edit, so the notebook's updatedAt is left alone and an open editor
 * elsewhere does not report a conflict that never happened.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  // Private session not unlocked here: as if it did not exist.
  if (await notebookHidden(id)) return new Response("Not found", { status: 404 });
  const notebook = await prisma.notebook.findUnique({ where: { id }, select: { id: true } });
  if (!notebook) return NextResponse.json({ error: "Not found." }, { status: 404 });

  const form = await request.formData();
  const files = form.getAll("images").filter((f): f is File => f instanceof File);
  if (files.length === 0) {
    return NextResponse.json({ error: "Choose an image." }, { status: 400 });
  }

  // The client measures each image before upload, so the server needs no
  // image-decoding dependency.
  const sizes = form.getAll("sizes").map((s) => String(s));

  // Check everything first, so a bad file in the batch adds nothing.
  for (const file of files) {
    if (!ALLOWED_IMAGE_TYPES.includes(file.type as (typeof ALLOWED_IMAGE_TYPES)[number])) {
      return NextResponse.json(
        { error: `${file.name || "That file"} is not an image we can show. Pick a JPG, PNG, WebP, GIF or AVIF.` },
        { status: 400 },
      );
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      return NextResponse.json(
        { error: `${file.name} is ${formatBytes(file.size)}. The limit is ${formatBytes(MAX_UPLOAD_BYTES)}.` },
        { status: 400 },
      );
    }
  }

  const created = [];
  for (const [index, file] of files.entries()) {
    const [w, h] = (sizes[index] ?? "").split("x").map(Number);
    const stored = await putFile({
      bytes: new Uint8Array(await file.arrayBuffer()),
      mimeType: file.type,
      fileName: file.name || "image",
      width: Number.isFinite(w) && w > 0 ? Math.round(w) : null,
      height: Number.isFinite(h) && h > 0 ? Math.round(h) : null,
    });
    const image = await prisma.notebookImage.create({
      data: { notebookId: id, fileId: stored.id },
      include: { file: { select: { fileName: true, width: true, height: true } } },
    });
    created.push(toNotebookImageView(image));
  }

  return NextResponse.json({ images: created });
}
