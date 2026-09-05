"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { FirebaseError } from "firebase/app";
import { isSignInWithEmailLink, signInWithEmailLink, signOut } from "firebase/auth";
import { AlertCircle, Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { clientAuth } from "@/lib/firebase/client";
import { EMAIL_STORAGE_KEY } from "../request-form";

/**
 * The other end of the emailed link.
 *
 * Firebase's action handler validates the code and bounces here carrying it in
 * the query string, so the whole exchange happens in the browser and the server
 * only ever sees the resulting ID token.
 *
 * `signInWithEmailLink` needs the address as well as the code. When the link is
 * opened in the browser that asked for it, `localStorage` has it and this page
 * is a spinner. When it is opened somewhere else — forwarded to a phone, or the
 * desktop client opened it — the address is asked for, and that second factor
 * is the point: a mail-forwarding rule or a shared inbox alone must not be
 * enough to take somebody's registration over.
 */

type State =
  | { kind: "working" }
  | { kind: "needs-email"; message?: string }
  | { kind: "error"; message: string };

export function CompleteSignIn({ from }: { from: string }) {
  const router = useRouter();
  const [state, setState] = React.useState<State>({ kind: "working" });
  const [email, setEmail] = React.useState("");
  const started = React.useRef(false);

  const finish = React.useCallback(
    async (address: string) => {
      setState({ kind: "working" });
      const auth = clientAuth();

      try {
        const credential = await signInWithEmailLink(auth, address, window.location.href);
        const idToken = await credential.user.getIdToken();

        const res = await fetch("/api/auth/session", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ idToken, intent: "registrant" }),
        });

        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          // Leave no half-signed-in Firebase state behind, or a retry silently
          // reuses the rejected account.
          await signOut(auth);
          setState({
            kind: "error",
            message: body.error ?? `Sign-in failed (${res.status}). Please request a new link.`,
          });
          return;
        }

        try {
          window.localStorage.removeItem(EMAIL_STORAGE_KEY);
        } catch {
          // Storage is unavailable; nothing was written either.
        }

        router.replace(from);
        router.refresh();
      } catch (err) {
        if (err instanceof FirebaseError) {
          if (err.code === "auth/invalid-email" || err.code === "auth/invalid-action-code") {
            // These two are not distinguished on purpose. The code is invalid
            // either because the link is spent or because the address does not
            // match it, and saying which would tell whoever opened a forwarded
            // link whether they had guessed the right mailbox.
            setState({
              kind: "needs-email",
              message:
                "That did not work. Check the address is the one the link was sent to — or request a new link, since each one can only be used once.",
            });
            return;
          }
          setState({ kind: "error", message: `${err.message} (${err.code})` });
          return;
        }
        setState({
          kind: "error",
          message: err instanceof Error ? err.message : "Sign-in failed.",
        });
      }
    },
    [from, router]
  );

  React.useEffect(() => {
    // Guarded because React runs effects twice in development, and the second
    // run would spend the code the first one already consumed.
    if (started.current) return;
    started.current = true;

    // Wrapped rather than run inline so that every branch settles state after
    // an await. Reading the URL and localStorage is legitimate work for an
    // effect — synchronously setting state from it is what causes the extra
    // render pass.
    void (async () => {
      if (!isSignInWithEmailLink(clientAuth(), window.location.href)) {
        setState({
          kind: "error",
          message:
            "This is not a valid sign-in link. It may have been cut short by your email app.",
        });
        return;
      }

      let stored: string | null = null;
      try {
        stored = window.localStorage.getItem(EMAIL_STORAGE_KEY);
      } catch {
        stored = null;
      }

      if (stored) await finish(stored);
      else setState({ kind: "needs-email" });
    })();
  }, [finish]);

  if (state.kind === "working") {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" />
        Signing you in…
      </p>
    );
  }

  if (state.kind === "error") {
    return (
      <div className="space-y-4">
        <div
          role="alert"
          className="flex gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0 text-destructive" />
          <p>{state.message}</p>
        </div>
        {/* Base UI composes with `render`, not Radix's `asChild`. */}
        <Button
          variant="outline"
          className="w-full"
          nativeButton={false}
          render={<Link href={`/register/sign-in?from=${encodeURIComponent(from)}`} />}
        >
          Request a new link
        </Button>
      </div>
    );
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const address = email.trim().toLowerCase();
        if (address) void finish(address);
      }}
      className="space-y-4"
    >
      <div className="space-y-1.5">
        <Label htmlFor="confirm-email">Confirm your email address</Label>
        <Input
          id="confirm-email"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@example.com"
        />
        <p className="text-xs text-muted-foreground">
          You opened this link on a different device or browser, so we need the address it was sent
          to.
        </p>
      </div>

      {state.message && (
        <div
          role="alert"
          className="flex gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0 text-destructive" />
          <p>{state.message}</p>
        </div>
      )}

      <Button type="submit" className="w-full" disabled={!email.trim()}>
        Continue
      </Button>
    </form>
  );
}
