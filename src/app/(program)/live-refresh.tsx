"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

/**
 * Keeps a server-rendered public page current, without making it a client page.
 *
 * **It receives a number and nothing else.** That is the whole design. The rule
 * `program-chrome.tsx` states — *nothing that came out of Firestore is
 * serialized as props to a client component* — survives intact, because this
 * component is handed no draw, no score and no name. It asks the server to
 * render the page again; the server is still the only thing that reads a stored
 * document, and every gate is re-evaluated in that render.
 *
 * That last part is not a side effect, it is the point. An organizer who turns
 * the scores switch off at 11am is obeyed by pages already open in a hall,
 * because `router.refresh()` re-runs `getProgramContext()` along with
 * everything else. A version of this that fetched a JSON endpoint and patched
 * the DOM would have to re-implement every gate to match — which is the failure
 * `/api/live/matches` avoids by re-checking, and which this avoids by never
 * having a second copy of the page at all.
 *
 * **Rescheduled after each refresh, never on a bare interval**, the same way
 * `/next` polls: on venue wifi a slow response would otherwise stack requests
 * up behind itself, and a hall full of phones is exactly where that matters.
 *
 * **Asleep while the tab is hidden.** A phone in a pocket must not spend the
 * afternoon waking a backend, and a reader coming back to a stale page wants it
 * fresh immediately rather than up to thirty seconds later — so becoming
 * visible refreshes at once and restarts the cycle.
 */
export function LiveRefresh({ seconds = 30 }: { seconds?: number }) {
  const router = useRouter();
  const [pending, startTransition] = React.useTransition();

  /**
   * Held in a ref so the timer effect does not list `pending` as a dependency.
   * It changes twice per refresh, and an effect that tore down and rebuilt its
   * timer on every change of it would never actually reach the timeout.
   *
   * Written in its own effect rather than during render — the same shape
   * `ScoreSheet` uses for `onSaveRef`, and for the same reason: a ref assigned
   * while rendering is a lint error the lint is right about.
   */
  const busy = React.useRef(false);
  React.useEffect(() => {
    busy.current = pending;
  }, [pending]);

  React.useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;

    const refresh = () => {
      if (cancelled || busy.current || document.visibilityState !== "visible") return;
      startTransition(() => router.refresh());
    };

    const tick = () => {
      refresh();
      if (!cancelled) timer = setTimeout(tick, seconds * 1000);
    };

    // A tab that comes back is refreshed now rather than on its next tick, and
    // the cycle restarts from that moment so the two cannot land together.
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      clearTimeout(timer);
      refresh();
      timer = setTimeout(tick, seconds * 1000);
    };

    timer = setTimeout(tick, seconds * 1000);
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [router, seconds]);

  return null;
}
