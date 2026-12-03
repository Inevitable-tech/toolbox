import { Skeleton } from "@/components/ui/skeleton";

export function ToolDetailSkeleton() {
  return (
    <div role="status" aria-label="正在加载工具详情" className="mx-auto max-w-[840px] space-y-5">
      <div className="flex justify-between"><Skeleton className="h-7 w-16" /><Skeleton className="h-7 w-28" /></div>
      <div className="field-plate overflow-hidden rounded-[12px] md:grid md:grid-cols-12">
        <Skeleton className="aspect-[15/8] w-full rounded-none md:col-span-7 md:self-start" />
        <div className="flex flex-col justify-between gap-6 p-5 sm:p-6 md:col-span-5 md:p-7">
          <Skeleton className="h-9 w-3/5" />
          <Skeleton className="h-3.5 w-2/5" />
          <Skeleton className="h-8 w-full" />
        </div>
      </div>
      <div className="field-plate space-y-3 rounded-[11px] p-4 sm:p-6">
        <Skeleton className="h-5 w-24" />
        <Skeleton className="h-[68px] w-full" />
        <Skeleton className="ml-auto h-7 w-24" />
      </div>
    </div>
  );
}
