"use client";

import * as React from "react";
import { AlertCircle, Loader2, Mail } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { requestSignInLinkAction } from "./actions";

/** Where the continue page looks for the address, when it is the same browser. */
export const EMAIL_STORAGE_KEY = "taikai.signInEmail";

/**
 * Ask for a sign-in link.
 *
 * The address is stashed in `localStorage` before the request goes out, so that
 * clicking the link in the same browser signs the person straight in.
 * `signInWithEmailLink` requires the email as well as the code — deliberately,
 * since an email-forwarding rule or a shared inbox would otherwise be enough to
 * take over an account. When the link is opened somewhere else the continue
 * page asks for the address again, which is the intended path, not a fallback.
 */
export function SignInRequestForm({ from }: { from: string }) {
  const [email, setEmail] = React.useState("");
  const [state, setState] = React.useState<
    | { kind: "idle" }
    | { kind: "sending" }
    | { kind: "sent"; to: string; devLink?: string }
    | { kind: "error"; message: string }
  >({ kind: "idle" });

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const address = email.trim().toLowerCase();
    if (!address) return;

    setState({ kind: "sending" });
    try {
      window.localStorage.setItem(EMAIL_STORAGE_KEY, address);
    } catch {
      // Private browsing, or storage disabled. The continue page will ask for
      // the address instead, so this is a smaller convenience than it looks.
    }

    const result = await requestSignInLinkAction(address, from);
    setState(
      result.ok
        ? { kind: "sent", to: address, ...(result.devLink ? { devLink: result.devLink } : {}) }
        : { kind: "error", message: result.error }
    );
  }

  if (state.kind === "sent") {
    return (
      <div className="space-y-4">
        <div className="flex gap-3 rounded-lg border border-primary/30 bg-primary/5 p-4">
          <Mail className="mt-0.5 size-4 shrink-0 text-primary" />
          <div className="space-y-1 text-sm">
            <p className="font-medium">Check your email</p>
            <p className="text-muted-foreground">
              A sign-in link is on its way to <strong className="text-foreground">{state.to}</strong>
              . It expires in an hour and can be used once.
            </p>
          </div>
        </div>

        {state.devLink && (
          // Development only — the server returns this only when no mail
          // provider is configured at all.
          <div className="space-y-1 rounded-lg border border-dashed p-3 text-xs">
            <p className="font-medium">No mail provider configured — link shown for development:</p>
            <a href={state.devLink} className="break-all text-primary underline underline-offset-2">
              {state.devLink}
            </a>
          </div>
        )}

        <button
          type="button"
          onClick={() => setState({ kind: "idle" })}
          className="text-xs text-muted-foreground underline-offset-4 hover:underline"
        >
          Use a different address
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor="signin-email">Email address</Label>
        <Input
          id="signin-email"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@example.com"
          disabled={state.kind === "sending"}
        />
      </div>

      <Button type="submit" className="w-full" disabled={state.kind === "sending" || !email.trim()}>
        {state.kind === "sending" && <Loader2 className="size-4 animate-spin" />}
        {state.kind === "sending" ? "Sending…" : "Email me a sign-in link"}
      </Button>

      {state.kind === "error" && (
        <div
          role="alert"
          className="flex gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0 text-destructive" />
          <p>{state.message}</p>
        </div>
      )}
    </form>
  );
}
