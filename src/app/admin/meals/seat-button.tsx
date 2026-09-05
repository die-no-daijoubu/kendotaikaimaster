"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";

import { setSenseiTableAction } from "./actions";

/**
 * Move one person between the sensei table and their dojo's block.
 *
 * Three destinations, not two, and the third is what makes the other two safe
 * to click: `"default"` clears the override so the person follows the grade
 * rule again. Without it an organizer who moved somebody by mistake leaves a
 * pinned decision behind that no screen ever explains.
 *
 * `router.refresh()` rather than a local fold: this changes a figure in the
 * day recap, the sensei block, one dojo's row and the printed sheet, and
 * recomputing all of those in the browser to save one round trip is how two
 * numbers on one screen start disagreeing.
 */
export function SeatButton({
  registrationId,
  seating,
  label,
  title,
}: {
  registrationId: string;
  seating: "sensei" | "dojo" | "default";
  label: string;
  title?: string;
}) {
  const router = useRouter();
  const [pending, start] = React.useTransition();

  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      title={title}
      disabled={pending}
      className="h-6 px-2 text-xs"
      onClick={() =>
        start(async () => {
          const result = await setSenseiTableAction({ registrationId, seating });
          if (!result.ok) {
            toast.error(result.problems[0] ?? "That could not be changed");
            return;
          }
          toast.success(
            seating === "sensei"
              ? "Moved to the sensei table"
              : seating === "dojo"
                ? "Counted with their dojo"
                : "Back to whatever the grade says"
          );
          router.refresh();
        })
      }
    >
      {pending && <Loader2 className="mr-1 size-3 animate-spin" />}
      {label}
    </Button>
  );
}
