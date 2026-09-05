export const metadata = { title: "Check-in" };

/**
 * Where a volunteer lands with no pass — an expired cookie, a bookmark of
 * `/door` itself, or a link that did not verify.
 *
 * There is nothing to sign in with, and saying so plainly is the whole content.
 * Same reasoning as `/dojo`: offering a form implies an account and a password
 * that somebody will then try to reset, at a door, with a queue behind them.
 *
 * The one difference from the dojo landing page is the first cause listed. A
 * roster link usually fails because it was truncated in an email; a door pass
 * usually fails because it has **expired**, which is what a pass is for.
 */
export default async function DoorLandingPage({
  searchParams,
}: {
  searchParams: Promise<{ pass?: string }>;
}) {
  const { pass } = await searchParams;
  const invalid = pass === "invalid";

  return (
    <main className="mx-auto flex min-h-svh max-w-md flex-col justify-center gap-4 p-6">
      <h1 className="text-xl font-semibold tracking-tight">
        {invalid ? "That pass isn't working" : "Check-in"}
      </h1>

      {invalid ? (
        <>
          <p className="text-sm text-muted-foreground">
            A door pass runs out at a time the organizers set — usually the end of the day it was
            issued for. It may also have been replaced by a newer one, or copied incompletely out
            of a message.
          </p>
          <p className="text-sm text-muted-foreground">
            Ask an organizer for a fresh link. It takes them a few seconds.
          </p>
        </>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            This page opens from the link an organizer sends you for your shift. There is no
            password — the link is what gets you in, and it stops working when the shift is over.
          </p>
          <p className="text-sm text-muted-foreground">
            Organizers do not need one: sign in and go to Check-in.
          </p>
        </>
      )}
    </main>
  );
}
