import { Skeleton } from "@/components/ui/skeleton";

export function ToolDetailSkeleton() {
  return (
    <div role="status" aria-label="正在加载工具详情" className="mx-auto max-w-[840px] space-y-5">
      <Skeleton className="h-7 w-24" />
      <Skeleton className="aspect-[15/8] w-full rounded-[12px]" />
      <Skeleton className="h-7 w-2/5" />
      <Skeleton className="h-4 w-4/5" />
      <Skeleton className="h-4 w-3/5" />
    </div>
  );
}
