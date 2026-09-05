"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { FirebaseError } from "firebase/app";
import { signInWithPopup, signInWithRedirect, signOut } from "firebase/auth";
import { AlertCircle, LogIn } from "lucide-react";
import { Button } from "@/components/ui/button";
import { clientAuth, googleProvider } from "@/lib/firebase/client";

/**
 * Google sign-in for organizers.
 *
 * Auth failures are always shown, never swallowed — and always with the email
 * that was refused. "Access denied" without naming the account is the single
 * most expensive sign-in bug to debug remotely, because the usual cause is
 * someone signing in with the wrong one of their three Google accounts.
 */
export function SignInForm({ from }: { from?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function signIn() {
    setBusy(true);
    setError(null);
    const auth = clientAuth();

    try {
      let credential;
      try {
        credential = await signInWithPopup(auth, googleProvider);
      } catch (err) {
        // A blocked popup is a browser setting, not a failure. Redirect
        // navigates away, so nothing after this runs on this page load.
        if (
          err instanceof FirebaseError &&
          (err.code === "auth/popup-blocked" || err.code === "auth/operation-not-supported-in-this-environment")
        ) {
          await signInWithRedirect(auth, googleProvider);
          return;
        }
        throw err;
      }

      const email = credential.user.email ?? "that account";
      const idToken = await credential.user.getIdToken();

      // Direct fetch rather than a helper, so each status is handled on its
      // own terms instead of collapsing into one "something went wrong".
      const res = await fetch("/api/auth/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken, intent: "staff" }),
      });

      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        // Leave no half-signed-in Firebase state behind, or the next attempt
        // silently reuses the rejected account.
        await signOut(auth);
        if (res.status === 403) {
          setError(body.error ?? `${email} is not authorized for the organizer app.`);
        } else if (res.status === 401) {
          setError("That sign-in could not be verified. Please try again.");
        } else {
          setError(body.error ?? `Sign-in failed (${res.status}). Please try again.`);
        }
        setBusy(false);
        return;
      }

      router.push(from && from.startsWith("/") ? from : "/admin");
      router.refresh();
    } catch (err) {
      if (err instanceof FirebaseError && err.code === "auth/popup-closed-by-user") {
        setError(null);
      } else if (err instanceof FirebaseError) {
        setError(`${err.message} (${err.code})`);
      } else {
        setError(err instanceof Error ? err.message : "Sign-in failed.");
      }
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <Button onClick={signIn} disabled={busy} className="w-full" size="lg">
        <LogIn className="size-4" />
        {busy ? "Signing in…" : "Sign in with Google"}
      </Button>

      {error && (
        <div
          role="alert"
          className="flex gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-foreground"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0 text-destructive" />
          <p>{error}</p>
        </div>
      )}
    </div>
  );
}
