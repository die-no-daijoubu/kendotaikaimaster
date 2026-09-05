import { BRAND } from "@/lib/branding";
import { redirect } from "next/navigation";
import Link from "next/link";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { canActAsRegistrant, getSession } from "@/lib/session";
import { safeReturnPath } from "@/lib/urls";
import { SignInRequestForm } from "./request-form";

export const metadata = { title: "Sign in to register" };

export default async function RegistrantSignInPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string }>;
}) {
  const { from } = await searchParams;
  const destination = safeReturnPath(from, "/register");

  // Already verified — there is nothing here for them to do.
  const session = await getSession();
  if (canActAsRegistrant(session)) redirect(destination);

  return (
    <main className="flex min-h-svh items-center justify-center p-6">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle>Register for {BRAND.name}</CardTitle>
          <CardDescription>
            We&apos;ll email you a link. There is no password to make or remember.
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-6">
          <SignInRequestForm from={destination} />

          <div className="space-y-3 border-t pt-4 text-xs text-muted-foreground">
            <p>
              {/*
                Said plainly because it is the first question anyone asks, and
                because the honest answer is a good one: the waiver at the end
                of this form is a signed legal record, and a signature has to be
                attributable to a mailbox somebody has actually proved they
                control.
              */}
              Confirming your address first means your waiver is properly attributed to you, and
              lets you come back later to change your registration.
            </p>
            <p>
              Organizers sign in{" "}
              <Link href="/login" className="underline underline-offset-4">
                here
              </Link>{" "}
              instead.
            </p>
          </div>
        </CardContent>
      </Card>
    </main>
  );
}
