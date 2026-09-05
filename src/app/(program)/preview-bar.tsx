import Link from "next/link";
import { Eye } from "lucide-react";

import { PUBLIC_SURFACE_LABEL } from "@/lib/publication";
import type { PreviewableSwitch } from "@/lib/view-as";

/**
 * The switch names as an organizer reads them on `/admin/settings`.
 *
 * Read from the surfaces rather than copied. This was the **third** hand-kept
 * copy of the same six words — settings, the picker and this bar — and a bar
 * whose job is to name exactly what is being previewed is the worst of the
 * three to let fall behind.
 */
const LABEL: Record<PreviewableSwitch, string> = PUBLIC_SURFACE_LABEL;

/**
 * The bar that says this is not what the public can see yet.
 *
 * B. It appears on public pages, which is unusual enough to need
 * a reason: the whole feature is *seeing the public site*, so the alternative —
 * previewing inside some admin frame — would be previewing the frame rather
 * than the thing. The bar is the smallest possible admission that the page is
 * not quite honest, and it exits in one click.
 *
 * It names the switches rather than saying "preview", because the mistake this
 * is guarding against is the reverse of an organizer seeing
 * brackets on the public site, concluding they are live, and not flipping the
 * switch. **"Not live yet" is the sentence that has to land**, so it is the
 * loudest thing here.
 *
 * A server component, like everything else under `(program)` bar the menu. It
 * only renders when `context.previewing` is non-empty, which `getProgramContext`
 * already filters down to switches that are genuinely off — so it never appears
 * over a page the public can already see.
 */
export function PreviewBar({ switches }: { switches: PreviewableSwitch[] }) {
  if (!switches.length) return null;

  const names = switches.map((s) => LABEL[s]);
  const list =
    names.length === 1
      ? names[0]
      : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

  return (
    <div className="border-b border-warn/50 bg-warn/10">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2 text-sm sm:px-6">
        <Eye className="size-4 shrink-0 text-warn" aria-hidden />
        <p className="min-w-0">
          <strong className="font-semibold">Preview — {list} are not live yet.</strong>{" "}
          <span className="text-muted-foreground">
            This is what the public will see once you turn {names.length === 1 ? "it" : "them"} on.
            Nobody else can see this.
          </span>
        </p>
        <Link
          href="/admin/settings"
          className="ml-auto shrink-0 rounded-md border border-warn/50 px-3 py-1 font-medium hover:bg-warn/20"
        >
          Back to settings
        </Link>
      </div>
    </div>
  );
}
