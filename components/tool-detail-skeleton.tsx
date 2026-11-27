import { Skeleton } from "@/components/ui/skeleton";

export function ToolDetailSkeleton() {
  return (
    <div role="status" aria-label="正在加载工具详情" className="mx-auto max-w-[840px] space-y-5">
      <Skeleton className="h-7 w-24" />
      <div className="field-plate overflow-hidden rounded-[12px] md:grid md:grid-cols-12">
        <Skeleton className="aspect-[15/8] w-full rounded-none md:col-span-7 md:aspect-auto md:min-h-[260px]" />
        <div className="space-y-3.5 p-5 sm:p-6 md:col-span-5 md:p-7">
          <Skeleton className="h-9 w-3/5" />
          <Skeleton className="h-3.5 w-2/5" />
          <Skeleton className="h-[5px] w-full" />
        </div>
      </div>
      <Skeleton className="h-4 w-4/5" />
      <Skeleton className="h-4 w-3/5" />
    </div>
  );
}
