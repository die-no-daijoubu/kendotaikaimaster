import { cn } from "@/lib/utils";
import type { SideId } from "@/types";

/**
 * Which competitor is aka and which is shiro.
 *
 * Every screen knew this and none of them said it: position carried
 * it — red was drawn first, on the sheet and in the tree — and position is not
 * something anybody should have to know a convention to read. So the identity
 * moves onto a coloured box against the name, and **nothing flips**: red stays
 * first everywhere, which is what the organizer chose when offered the
 * alternative of matching the paper sheet's white-on-the-left.
 *
 * *"Let's have everything be uniform, so we can keep it red - white."*
 *
 * White is drawn as a white fill with a border rather than as a pale grey,
 * because the ribbon is white and a grey box beside a red one reads as
 * "disabled". The border is what makes it visible on a white card, and it is
 * why `--side-white` is never used as text — see `check-contrast.mjs`.
 */
export function SideSwatch({ side, className }: { side: SideId; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "inline-block size-2.5 shrink-0 rounded-[3px] border",
        side === "red"
          ? "border-side-red bg-side-red"
          : "border-muted-foreground/50 bg-side-white",
        className
      )}
    />
  );
}

/**
 * The swatch and the name together.
 *
 * `SideId` is not localised anywhere in this app and is not spelled out here
 * either — the swatch *is* the word. What the screen reader gets is the word,
 * because a coloured box is exactly the thing that does not survive being read
 * aloud.
 */
export function SideBadge({
  side,
  name,
  className,
  nameClassName,
}: {
  side: SideId;
  name: string;
  className?: string;
  nameClassName?: string;
}) {
  return (
    <span className={cn("inline-flex min-w-0 items-center gap-1.5", className)}>
      <SideSwatch side={side} />
      <span className="sr-only">{side === "red" ? "Red:" : "White:"}</span>
      <span className={cn("min-w-0 truncate", nameClassName)}>{name}</span>
    </span>
  );
}
