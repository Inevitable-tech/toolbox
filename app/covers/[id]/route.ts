import { db, Fault, handle, uuid } from "@/lib/server/base";

export function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await params;
    const [cover] = await db()<{ jpeg: Buffer }[]>`SELECT jpeg FROM website_covers WHERE id=${uuid(id)}`;
    if (!cover) throw new Fault(404, "Cover not found");
    return new Response(new Uint8Array(cover.jpeg), {
      headers: {
        "Content-Type": "image/jpeg",
        "Cache-Control": "public, max-age=604800, immutable",
        "X-Content-Type-Options": "nosniff",
      },
    });
  });
}
