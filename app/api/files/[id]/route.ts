import { getFile } from "@/lib/storage";
import { fileHidden } from "@/lib/campaigns";

/** Serves stored bytes. Files are immutable once uploaded, so this caches hard. */
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  // Private session not unlocked here: as if it did not exist.
  if (await fileHidden(id)) return new Response("Not found", { status: 404 });
  const file = await getFile(id);
  if (!file) return new Response("Not found", { status: 404 });

  const download = new URL(request.url).searchParams.get("download") === "1";
  const safeName = file.fileName.replace(/[^\w. -]+/g, "_") || "file";

  return new Response(new Uint8Array(file.bytes), {
    headers: {
      "Content-Type": file.mimeType,
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${safeName}"`,
      // Private, not public: a file in a locked session must never sit in a
      // shared cache (Cloudflare's included) where anyone could be served it.
      "Cache-Control": "private, max-age=31536000, immutable",
    },
  });
}
