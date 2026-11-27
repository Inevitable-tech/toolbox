// A share opens the confirmation UI. Only its Save button can mutate the library.
export async function POST(request: Request) {
  const form = await request.formData();
  const fragment = new URLSearchParams();
  for (const key of ["url", "text", "title"]) {
    const value = form.get(key);
    if (typeof value === "string") fragment.set(key, value.slice(0, 8192));
  }
  return new Response(null, { status: 303, headers: { Location: "/#receive=" + fragment.toString(), "Cache-Control": "no-store" } });
}
