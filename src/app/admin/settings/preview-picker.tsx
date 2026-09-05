import Link from "next/link";
import { Eye } from "lucide-react";

import { PUBLIC_SURFACE_LABEL } from "@/lib/publication";
import { PREVIEWABLE_SWITCHES, type PreviewableSwitch } from "@/lib/view-as";
import type { TournamentSettings } from "@/types";
import { setPreviewAction } from "./preview-actions";

/**
 * Every previewable switch is a public surface, so the names come from the one
 * place both settings screens read them. A second copy here is how the two
 * screens drifted on wording before.
 */
const LABEL: Record<PreviewableSwitch, string> = PUBLIC_SURFACE_LABEL;

/**
 * "Show me what they will get."
 *
 * Sits with the switches because that is where the question is asked. It
 * exists for one reason: sixteen divisions were published, the year
 * switch was off, and the only way to find out what the public could see was to
 * turn it on and look — which is to say, to publish and then check.
 *
 * **Only the switches that are off are offered, and when none are off this
 * renders nothing at all.** Previewing something already live would show the
 * site exactly as it is and teach an organizer that the preview does nothing.
 * An empty section explaining itself is worse than no section: on a finished
 * year — which is the state this page is in for eleven months — it is a control
 * that cannot do anything, sitting above the switches it appears to be about.
 */
export function PreviewPicker({
  published,
  previewing,
}: {
  published: TournamentSettings["published"];
  previewing: PreviewableSwitch[];
}) {
  const offNow = PREVIEWABLE_SWITCHES.filter((s) => !published[s]);
  const active = new Set(previewing);

  // Nothing to preview and nothing being previewed: say nothing.
  if (!offNow.length && !previewing.length) return null;

  return (
    <section className="space-y-3 rounded-lg border bg-card p-4">
      <div>
        <h2 className="flex items-center gap-2 font-medium">
          <Eye className="size-4 text-muted-foreground" aria-hidden />
          Preview before you publish
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Browse the public site as if these were switched on, without switching them on. Only you
          see it — nothing here changes what anybody else can read.
        </p>
      </div>

      {offNow.length === 0 ? (
        // Reachable only while a preview is still running against switches that
        // have since been turned on — so the way out has to stay on screen, or
        // the cookie sits there until it expires with nothing offering to clear
        // it.
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-sm text-muted-foreground">
            Everything you were previewing is published now.
          </p>
          <form action={setPreviewAction}>
            <input type="hidden" name="clear" value="1" />
            <button
              type="submit"
              className="rounded-md border border-warn/50 px-3 py-1.5 text-sm font-medium hover:bg-warn/20"
            >
              Stop previewing
            </button>
          </form>
        </div>
      ) : (
        <form action={setPreviewAction} className="space-y-3">
          <div className="flex flex-wrap gap-x-4 gap-y-2">
            {offNow.map((s) => (
              <label key={s} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  name="switches"
                  value={s}
                  defaultChecked={active.has(s)}
                  className="size-4 rounded border-input"
                />
                {LABEL[s]}
              </label>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="submit"
              className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90"
            >
              {previewing.length ? "Update preview" : "Start preview"}
            </button>

            {previewing.length > 0 && (
              <>
                <Link
                  href="/"
                  className="rounded-md border px-4 py-2 text-sm font-medium hover:bg-muted"
                >
                  Open the public site
                </Link>
                <button
                  type="submit"
                  name="clear"
                  value="1"
                  className="rounded-md border border-warn/50 px-4 py-2 text-sm font-medium hover:bg-warn/20"
                >
                  Stop previewing
                </button>
              </>
            )}
          </div>
        </form>
      )}
    </section>
  );
}
