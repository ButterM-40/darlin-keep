import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { deleteFileIfOrphaned } from "@/lib/storage";
import { notebookHidden } from "@/lib/campaigns";

/** Takes an image out of a notebook, and drops its bytes once nothing else uses them. */
export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string; imageId: string }> },
) {
  const { id, imageId } = await context.params;
  // Private session not unlocked here: as if it did not exist.
  if (await notebookHidden(id)) return new Response("Not found", { status: 404 });
  const image = await prisma.notebookImage.findFirst({
    where: { id: imageId, notebookId: id },
    select: { fileId: true },
  });
  if (!image) return NextResponse.json({ ok: true });

  await prisma.notebookImage.delete({ where: { id: imageId } });
  await deleteFileIfOrphaned(image.fileId);
  return NextResponse.json({ ok: true });
}
