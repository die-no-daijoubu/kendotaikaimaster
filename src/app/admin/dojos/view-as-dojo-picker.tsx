import { Eye } from "lucide-react";

import { startViewAsDojoAction, stopViewAsDojoAction } from "./view-as-dojo-actions";

/**
 * "Open this dojo's roster portal, read-only."
 *
 * Admin only, so it is not rendered at all for the admins who otherwise
 * run this page. D.
 *
 * The thing worth saying on the control itself is **why it is safe and what it
 * still is**: every entry on a dojo's roster is already visible to an organizer
 * on `/admin/registrations`, so this discloses nothing new — it renders the same
 * data the way the rep sees it, which is the only way to answer "the portal
 * shows me nothing". It is still recorded, and it still cannot write.
 */
export function ViewAsDojoPicker({
  dojos,
  active,
}: {
  dojos: { id: string; name: string }[];
  active: string | null;
}) {
  const current = active ? dojos.find((d) => d.id === active) : null;

  return (
    <section className="space-y-3 rounded-lg border bg-card p-4">
      <div>
        <h2 className="flex items-center gap-2 font-medium">
          <Eye className="size-4 text-muted-foreground" aria-hidden />
          Open a dojo&rsquo;s roster portal
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Shows you what that dojo&rsquo;s representative sees, for when they report that the portal
          is empty or wrong. It is read-only — every button there will refuse — and it is written to
          the audit log. Nothing on it is data you cannot already read on this screen.
        </p>
      </div>

      {current ? (
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-sm">
            Currently open: <strong className="font-medium">{current.name}</strong>
          </p>
          <a
            href="/dojo/roster"
            className="rounded-md border px-3 py-1.5 text-sm font-medium hover:bg-muted"
          >
            Go to the portal
          </a>
          <form action={stopViewAsDojoAction}>
            <button
              type="submit"
              className="rounded-md border border-warn/50 px-3 py-1.5 text-sm font-medium hover:bg-warn/20"
            >
              Stop
            </button>
          </form>
        </div>
      ) : (
        <form action={startViewAsDojoAction} className="flex flex-wrap items-center gap-2">
          <label className="sr-only" htmlFor="view-as-dojo">
            Which dojo
          </label>
          {/*
            `bg-background text-foreground` on the select **and on every
            option**, not `bg-transparent`.

            A native dropdown paints its list on the operating system's own
            surface rather than on the card this sits in, and a transparent
            select gives that list nothing to paint on — in dark mode the
            options came out dim grey on near-black and were unreadable until
            you arrowed onto one. `dojo-switcher.tsx` hit the same thing from
            the other direction and left the same note.
          */}
          <select
            id="view-as-dojo"
            name="dojoId"
            defaultValue=""
            required
            className="h-9 rounded-md border border-input bg-background px-2 text-sm text-foreground"
          >
            <option value="" disabled className="bg-background text-foreground">
              Choose a dojo…
            </option>
            {dojos.map((d) => (
              <option key={d.id} value={d.id} className="bg-background text-foreground">
                {d.name}
              </option>
            ))}
          </select>
          <button
            type="submit"
            className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90"
          >
            Open read-only
          </button>
        </form>
      )}
    </section>
  );
}
