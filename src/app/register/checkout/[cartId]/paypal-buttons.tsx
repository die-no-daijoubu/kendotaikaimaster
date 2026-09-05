"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, Loader2 } from "lucide-react";

/**
 * PayPal's Smart Buttons.
 *
 * The SDK script is injected rather than imported: it is a third-party global
 * that attaches `window.paypal`, and there is no bundler-friendly module for
 * it. Loaded on this page only, so the rest of the app does not carry it.
 *
 * Both callbacks talk to our own server rather than to PayPal directly.
 * `createOrder` asks for an order priced from the stored cart; `onApprove`
 * asks for a capture that is checked against that cart before anything is
 * marked paid. The browser never handles an amount, which is the whole point.
 */

interface PayPalActions {
  order?: unknown;
}

interface PayPalNamespace {
  Buttons: (config: {
    style?: Record<string, string>;
    createOrder: () => Promise<string>;
    onApprove: (data: { orderID: string }, actions: PayPalActions) => Promise<void>;
    onCancel?: () => void;
    onError?: (err: unknown) => void;
  }) => { render: (target: HTMLElement) => Promise<void>; close?: () => void };
}

declare global {
  interface Window {
    paypal?: PayPalNamespace;
  }
}

const SCRIPT_ID = "paypal-sdk";

function loadSdk(clientId: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (window.paypal) return resolve();

    const existing = document.getElementById(SCRIPT_ID);
    if (existing) {
      existing.addEventListener("load", () => resolve());
      existing.addEventListener("error", () => reject(new Error("PayPal could not be loaded")));
      return;
    }

    const script = document.createElement("script");
    script.id = SCRIPT_ID;
    script.src = `https://www.paypal.com/sdk/js?client-id=${encodeURIComponent(
      clientId
    )}&currency=USD&intent=capture&disable-funding=paylater`;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("PayPal could not be loaded"));
    document.body.appendChild(script);
  });
}

export function PayPalButtons({ cartId, clientId }: { cartId: string; clientId: string }) {
  const router = useRouter();
  const container = React.useRef<HTMLDivElement>(null);
  const [status, setStatus] = React.useState<"loading" | "ready" | "capturing" | "error">(
    "loading"
  );
  const [error, setError] = React.useState<string | null>(null);

  // Held in a ref because the SDK's callbacks are registered once, when the
  // buttons render, and would otherwise close over the first render's router
  // for the life of the page. Written in an effect rather than during render —
  // a ref mutated mid-render is a value React is entitled to discard.
  const finish = React.useRef<() => void>(() => {});
  React.useEffect(() => {
    finish.current = () => {
      router.replace(`/register/confirmation/${cartId}`);
      router.refresh();
    };
  }, [cartId, router]);

  React.useEffect(() => {
    let cancelled = false;

    void loadSdk(clientId)
      .then(() => {
        if (cancelled || !container.current || !window.paypal) return;

        const buttons = window.paypal.Buttons({
          style: { layout: "vertical", shape: "rect", label: "pay" },

          createOrder: async () => {
            setError(null);
            const res = await fetch("/api/payments/create-order", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ cartId }),
            });
            const body = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(body.error ?? "The payment could not be started");
            return body.orderId as string;
          },

          onApprove: async (data) => {
            setStatus("capturing");
            const res = await fetch("/api/payments/capture", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ cartId, orderId: data.orderID }),
            });
            const body = await res.json().catch(() => ({}));

            if (!res.ok) {
              setStatus("error");
              // Named plainly rather than softened. If the money left their
              // account and this failed anyway, the webhook will settle it —
              // and saying so is more use than "something went wrong".
              setError(
                `${body.error ?? "The payment could not be completed."} If you were charged, ` +
                  `it will be confirmed automatically within a few minutes — please do not pay again.`
              );
              return;
            }

            finish.current();
          },

          onCancel: () => {
            setStatus("ready");
            setError(null);
          },

          onError: (err: unknown) => {
            setStatus("error");
            setError(err instanceof Error ? err.message : "PayPal reported a problem.");
          },
        });

        void buttons.render(container.current).then(() => {
          if (!cancelled) setStatus("ready");
        });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setStatus("error");
        setError(err instanceof Error ? err.message : "PayPal could not be loaded");
      });

    return () => {
      cancelled = true;
    };
  }, [cartId, clientId]);

  return (
    <div className="space-y-3">
      {status === "loading" && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" />
          Loading payment…
        </p>
      )}

      {status === "capturing" && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" />
          Confirming your payment — please don&apos;t close this page.
        </p>
      )}

      <div ref={container} className={status === "capturing" ? "pointer-events-none opacity-50" : ""} />

      {error && (
        <div
          role="alert"
          className="flex gap-2 rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0 text-destructive" />
          <p>{error}</p>
        </div>
      )}
    </div>
  );
}
