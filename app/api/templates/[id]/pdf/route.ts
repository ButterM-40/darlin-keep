import { prisma } from "@/lib/db";
import { templateHidden } from "@/lib/campaigns";

/** Serves the blank sheet that the editor renders as its background. */
export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  // Private session not unlocked here: as if it did not exist.
  if (await templateHidden(id)) return new Response("Not found", { status: 404 });
  const template = await prisma.template.findUnique({
    where: { id },
    select: { pdf: true },
  });
  if (!template) return new Response("Not found", { status: 404 });

  return new Response(new Uint8Array(template.pdf), {
    headers: {
      "Content-Type": "application/pdf",
      // Templates are immutable once uploaded, so this can cache hard; but
      // privately, since one from a private session must never sit in a
      // shared cache (Cloudflare's included).
      "Cache-Control": "private, max-age=31536000, immutable",
    },
  });
}
