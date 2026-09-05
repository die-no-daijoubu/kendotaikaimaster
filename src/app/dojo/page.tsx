import { BRAND } from "@/lib/branding";
import { redirect } from "next/navigation";

import { getDojoAccess } from "@/lib/dojo-session";
import { SignInRequestForm } from "../register/sign-in/request-form";

export const metadata = { title: "Dojo roster" };
export const dynamic = "force-dynamic";

/**
 * The front door, and a permanent address.
 *
 * **This URL is the whole link now.** Until 2026-08-11 a rep arrived on
 * `/dojo/{token}` and this page existed only to explain that a link had
 * stopped working; the token was the credential, so it could never be shown
 * twice and every reissue silently broke the bookmark. replaced it
 * with a sign-in, which makes `/dojo` printable, forwardable and worth nothing
 * to anyone not on a dojo's contact list —
 *
 * Three states, and the third is the interesting one:
 *
 *   1. Not signed in → ask for an address and mail a link. The same flow
 *      registrants use, deliberately: one sign-in for somebody who both runs a
 *      club and competes.
 *   2. Signed in and a contact → straight to the roster.
 *   3. **Signed in and not a contact** → say so here, after the fact. The
 *      sign-in link itself is sent to any address that asks for one, exactly as
 *      the registrant flow does; refusing to send would tell anybody who can
 *      type an address which addresses are on a dojo's contact list.
 */
export default async function DojoLandingPage() {
  const access = await getDojoAccess();

  if (access?.current) redirect("/dojo/roster");

  const signedInElsewhere = access !== null;

  return (
    <main className="mx-auto flex min-h-svh max-w-md flex-col justify-center gap-5 p-6">
      <div className="space-y-1">
        <p className="text-xs font-medium tracking-widest text-muted-foreground uppercase">{BRAND.name}</p>
        <h1 className="text-xl font-semibold tracking-tight">Your dojo&apos;s roster</h1>
      </div>

      {signedInElsewhere ? (
        <>
          <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-sm">
            <p className="font-medium">
              {access.email} is not a contact for any dojo this year.
            </p>
            <p className="mt-1 text-muted-foreground">
              Roster access is per person. If you help run a dojo, ask the organizers — or another
              contact at your dojo — to add this address.
            </p>
          </div>
          <p className="text-xs text-muted-foreground">
            {/* The common case is signing in with the wrong one of two
                addresses, so offer the fix before the support email. */}
            Signed in with the wrong address? Ask for a link to the one the organizers have on
            file.
          </p>
          <SignInRequestForm from="/dojo" />
        </>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            Check that everyone from your dojo is entered and in the right divisions, say who needs
            placing on a team, and confirm the roster.
          </p>
          <SignInRequestForm from="/dojo" />
          <p className="border-t pt-4 text-xs text-muted-foreground">
            Use the address the organizers have on file for your dojo. There is no password — we
            email you a link. Bookmark this page: the address never changes.
          </p>
        </>
      )}
    </main>
  );
}
