"use client";

import { Printer } from "lucide-react";

import { Button } from "@/components/ui/button";

/**
 * The Print button.
 *
 * A client island rather than a client page: everything else on these routes is
 * a server-rendered table, and `window.print()` is the only thing on the whole
 * screen that needs a browser.
 */
export function PrintButton({ label = "Print" }: { label?: string }) {
  return (
    <Button variant="outline" size="sm" className="no-print" onClick={() => window.print()}>
      <Printer className="size-3.5" />
      {label}
    </Button>
  );
}
