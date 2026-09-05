"use client";

import { useSyncExternalStore } from "react";
import { useTheme } from "next-themes";
import { Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";

/**
 * The store that never changes: `false` while server-rendering and hydrating,
 * `true` once. React re-renders when the two snapshots disagree, which is
 * exactly the "have we hydrated yet" signal — and it gets there without an
 * effect whose only job is to set state on mount.
 */
const neverChanges = () => () => {};
const useHydrated = () => useSyncExternalStore(neverChanges, () => true, () => false);

export function ThemeToggle({ className }: { className?: string }) {
  const { resolvedTheme, setTheme } = useTheme();

  // The server has no idea which theme the browser will resolve to, so
  // rendering an icon before hydration guarantees a mismatch. Reserve the
  // space instead, and let it fill in.
  const hydrated = useHydrated();

  const dark = resolvedTheme === "dark";

  return (
    <Button
      variant="ghost"
      size="icon"
      className={className}
      /*
       * Gated on hydration like the icon, and for a sharper reason. The server
       * cannot know the resolved theme, so it always rendered the light-mode
       * label — and React does not patch up attribute mismatches, only text and
       * children. The label therefore stayed wrong for the life of the page:
       * a screen-reader user in dark mode was told the button switches *to*
       * dark. Invisible in every screenshot, which is why it survived.
       */
      aria-label={
        !hydrated ? "Switch theme" : dark ? "Switch to light theme" : "Switch to dark theme"
      }
      onClick={() => setTheme(dark ? "light" : "dark")}
    >
      {hydrated ? (
        dark ? (
          <Moon className="size-4" />
        ) : (
          <Sun className="size-4" />
        )
      ) : (
        <span className="size-4" />
      )}
    </Button>
  );
}
