import * as React from "react";
import { ToolDetailView } from "@/components/tool-detail-view";
import { Skeleton } from "@/components/ui/skeleton";

export default async function ToolDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  return (
    <React.Suspense
      fallback={
        <div className="mx-auto max-w-[820px] space-y-5">
          <Skeleton className="h-7 w-28" />
          <Skeleton className="h-[260px] w-full rounded-xl" />
          <Skeleton className="h-44 w-full rounded-xl" />
        </div>
      }
    >
      <ToolDetailView toolId={decodeURIComponent(id)} />
    </React.Suspense>
  );
}
