import { Check, CircleAlert, LoaderCircle } from "lucide-react";
import { cn } from "@/lib/utils";

export type PartStatus = { number: number; text: string; tone: "done" | "working" | "failed" | "waiting" };

export const partAnchor = (number: number) => "part-" + number;

// 한 화면에 이어 붙인 회차의 구간으로 바로 이동한다.
export function PartNav({ parts, className }: { parts: PartStatus[]; className?: string }) {
  return <nav aria-label="구간 이동" className={className}>
    <ol className="grid grid-cols-4 gap-2 workspace-small:gap-1">
      {parts.map(({ number, text, tone }) => <li key={number} className="min-w-0">
        <a href={"#" + partAnchor(number)}
          className="flex min-h-11 items-center justify-between gap-2 rounded-md border bg-card px-3 py-2 hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring workspace-narrow:justify-center workspace-narrow:px-1.5">
          <span className="font-semibold whitespace-nowrap">{number}구간</span>{" "}
          <span className={cn("flex items-center gap-1 text-sm whitespace-nowrap",
            tone === "done" ? "text-accent-foreground" : tone === "failed" ? "text-destructive" : "text-muted-foreground")}>
            {tone === "working" && <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" />}
            {tone === "done" && <Check aria-hidden="true" className="size-4" />}
            {tone === "failed" && <CircleAlert aria-hidden="true" className="size-4" />}
            <span className="workspace-narrow:sr-only">{text}</span>
          </span>
        </a>
      </li>)}
    </ol>
  </nav>;
}
