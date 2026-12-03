import Link from "next/link";
import { AlertCircle, ArrowLeft } from "lucide-react";
import { SharedToolMasthead } from "@/components/shared-tool-masthead";
import { Button } from "@/components/ui/button";

export default function SharedLibraryNotFound() {
  return (
    <div className="min-h-dvh flex flex-col dither-canvas-top">
      <SharedToolMasthead label="分享工具库" maxWidthClassName="max-w-[1160px]" />
      <main className="flex-1 mx-auto flex w-full max-w-[600px] items-center justify-center px-4 py-12">
        <div className="field-plate w-full rounded-[12px] p-6 sm:p-8 text-center space-y-3">
          <AlertCircle
            aria-hidden="true"
            className="mx-auto h-5 w-5 text-muted-foreground"
          />
          <h1 className="font-editorial text-[20px] font-medium text-foreground">
            分享链接无效或已关闭
          </h1>
          <p className="text-[13px] leading-relaxed text-muted-foreground">
            该工具库可能已关闭分享，或链接地址不完整。
          </p>
          <div className="pt-2">
            <Button asChild variant="outline" size="sm">
              <Link href="/">
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>打开 Toolbox</span>
              </Link>
            </Button>
          </div>
        </div>
      </main>
    </div>
  );
}
