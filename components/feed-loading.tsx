import { Skeleton } from "@/components/ui/skeleton";

export function FeedLoadingRows() {
  return (
    <div role="status" aria-label="正在加载更新动态" className="field-plate rounded-[11px] p-2 sm:p-3">
      <div className="divide-y divide-border/80">
        {Array.from({ length: 6 }, (_, index) => (
          <div key={index} className="space-y-2.5 px-3 py-4">
            <Skeleton className="h-5 w-3/5" />
            <Skeleton className="h-5 w-4/5" />
            <Skeleton className="h-[17px] w-2/5" />
          </div>
        ))}
      </div>
      <div className="h-12" />
    </div>
  );
}

export function FeedLoading() {
  return (
    <div className="mx-auto max-w-[880px] space-y-5">
      <div className="space-y-3">
        <div className="flex justify-between">
          <Skeleton className="h-8 w-28" />
          <Skeleton className="h-7 w-16" />
        </div>
        <Skeleton className="h-[5px] w-full" />
        <div className="flex flex-col gap-2.5 sm:flex-row sm:justify-between">
          <Skeleton className="h-8 w-44" />
          <Skeleton className="h-8 w-full sm:w-[380px]" />
        </div>
      </div>
      <div className="h-4" />
      <FeedLoadingRows />
    </div>
  );
}
