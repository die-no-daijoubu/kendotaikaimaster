import { getProgramContext } from "@/lib/program";
import { getPublicSearchOptions, searchPublicMatches } from "@/lib/program-search";
import { NotPublished, PageHeading } from "../program-chrome";
import { Lookup } from "./lookup";

export const metadata = {
  title: "Find your match",
  description: "Pick your name, your team or your dojo to see where and when you fight.",
};

/** Dynamic, not cached: a publish switch has to take effect on the next request. See /schedule. */
export const dynamic = "force-dynamic";

/**
 * The page that answers the question by *person* rather than by division.
 *
 * for the shape of the controls. Gated by
 * `published.brackets` and nothing else — it cannot show anything the draws are
 * not already showing, so a second switch would only be a second thing to
 * forget at seven in the morning.
 *
 * **Rendered once on the server with the answer already in it, then polled.**
 * The first paint is a real result, so somebody arriving from a QR code with a
 * name in the address bar reads it without waiting for JavaScript — and the
 * polling in `Lookup` is what keeps it true for the twenty minutes they leave
 * it open. Neither half is redundant: the server render is what makes it work
 * on a bad connection in a hall, and the poll is what makes "On court now" mean
 * anything.
 *
 * The dropdown lists come from here too, once, rather than from the poll — see
 * `getPublicSearchOptions`.
 */
export default async function FindYourMatchPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; pick?: string; dojo?: string }>;
}) {
  const params = await searchParams;
  const one = (value: string | undefined) => (typeof value === "string" ? value : "");

  const selection = one(params.pick)
    ? { pick: one(params.pick) }
    : one(params.dojo)
      ? { dojo: one(params.dojo) }
      : { q: one(params.q) };

  const context = await getProgramContext();
  if (!context.published.brackets) {
    return <NotPublished what="brackets" year={context.displayYear} plural />;
  }

  const [options, initial] = await Promise.all([
    getPublicSearchOptions(context),
    searchPublicMatches(context, selection),
  ]);

  return (
    <>
      <PageHeading
        title="Find your match"
        lead="Your court, your next match, and how many are ahead of you — and the court you referee, if you do. Updates are live but can lag behind the hall, so listen for announcements."
      />
      <Lookup options={options} initialSelection={selection} initialResult={initial} />
    </>
  );
}
