export const dynamic = "force-dynamic";

export function GET() {
  const commit = process.env.RAILWAY_GIT_COMMIT_SHA;
  return Response.json(
    { commit: commit && /^[0-9a-f]{40}$/.test(commit) ? commit : null },
    { headers: { "Cache-Control": "no-store" } },
  );
}
