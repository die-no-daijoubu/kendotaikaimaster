import { BRAND } from "@/lib/branding";
import { redirect } from "next/navigation";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getSession } from "@/lib/session";
import { SignInForm } from "./sign-in-form";

// The root layout applies the `%s · ${BRAND.name}` template, so this must not
// repeat it.
export const metadata = { title: "Sign in" };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string }>;
}) {
  const { from } = await searchParams;
  const session = await getSession();

  // Already signed in as an organizer — no reason to show a sign-in page.
  if (session?.staff) {
    redirect(from && from.startsWith("/") ? from : "/admin");
  }

  return (
    <main className="flex min-h-svh items-center justify-center p-6">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle>{BRAND.name} organizers</CardTitle>
          <CardDescription>
            Sign in with the Google account the organizers have on file for you.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <SignInForm from={from} />
          <p className="text-xs text-muted-foreground">
            Competitors don&apos;t sign in here — use the link in your registration email.
          </p>
        </CardContent>
      </Card>
    </main>
  );
}
