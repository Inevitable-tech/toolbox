import * as React from "react";
import { ToolDetailView } from "@/components/tool-detail-view";
import { ToolDetailSkeleton } from "@/components/tool-detail-skeleton";

export default async function ToolDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  return (
    <React.Suspense fallback={<ToolDetailSkeleton />}>
      <ToolDetailView toolId={decodeURIComponent(id)} />
    </React.Suspense>
  );
}
