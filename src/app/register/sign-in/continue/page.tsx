import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { safeReturnPath } from "@/lib/urls";
import { CompleteSignIn } from "./complete-sign-in";

export const metadata = { title: "Signing in" };

/**
 * Deliberately does not check the session and redirect away when one exists.
 *
 * Somebody who is already signed in as one address and opens a link for another
 * is switching accounts, which is a thing organizers do constantly while
 * testing and families do occasionally in earnest. Bouncing them to the form
 * would silently keep them as the wrong person.
 */
export default async function ContinueSignInPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string }>;
}) {
  const { from } = await searchParams;

  return (
    <main className="flex min-h-svh items-center justify-center p-6">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle>Signing you in</CardTitle>
          <CardDescription>This only takes a moment.</CardDescription>
        </CardHeader>
        <CardContent>
          <CompleteSignIn from={safeReturnPath(from, "/register")} />
        </CardContent>
      </Card>
    </main>
  );
}
