import * as React from "react"

/**
 * Whether the viewport is phone-sized.
 *
 * Subscribed through `useSyncExternalStore` rather than mirrored into state by
 * an effect. `matchMedia` is an external store, which is what this hook is for,
 * and reading it directly removes two problems the effect version had:
 *
 *   - **No render at the wrong width.** The effect version returned `false` on
 *     the first client render and corrected itself afterwards, so the sidebar
 *     mounted in its desktop form on a phone and then snapped.
 *   - **One source of truth for the breakpoint.** It previously subscribed to a
 *     media query but read `window.innerWidth`, and those disagree by the width
 *     of a scrollbar — the two could report different answers within a few
 *     pixels of the boundary.
 */

const MOBILE_BREAKPOINT = 768
const QUERY = `(max-width: ${MOBILE_BREAKPOINT - 1}px)`

// Created on first use, never at module scope: this file is imported into
// server-rendered modules, where `window` does not exist.
let query: MediaQueryList | null = null
const media = () => (query ??= window.matchMedia(QUERY))

function subscribe(onChange: () => void) {
  const mql = media()
  mql.addEventListener("change", onChange)
  return () => mql.removeEventListener("change", onChange)
}

export function useIsMobile(): boolean {
  return React.useSyncExternalStore(
    subscribe,
    () => media().matches,
    // The server has no viewport. Desktop is the safer guess: a sidebar that
    // renders expanded and collapses is a worse first frame than one that
    // renders collapsed and opens.
    () => false
  )
}
