import { boundedBody, Fault } from "@/lib/server/base";

// The redirect only drafts a link. Account and quota checks run when the user saves.
export async function POST(request: Request) {
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/x-www-form-urlencoded") {
    return new Response("Unsupported share format", { status: 415 });
  }

  try {
    const form = new URLSearchParams((await boundedBody(request, 32_768)).toString("utf8"));
    const fragment = new URLSearchParams();
    for (const key of ["url", "text", "title"]) {
      const value = form.get(key);
      if (value !== null) fragment.set(key, value.slice(0, 8192));
    }
    return new Response(null, {
      status: 303,
      headers: { Location: "/#receive=" + fragment, "Cache-Control": "no-store" },
    });
  } catch (error) {
    if (!(error instanceof Fault)) throw error;
    return new Response(error.message, { status: error.status });
  }
}
