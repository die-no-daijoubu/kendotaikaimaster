import { Section } from "./section";

/** Who to ask, and the route that reaches the organizers with an entry attached. */
export function QuestionsSection({ contactEmail }: { contactEmail: string }) {
  return (
    <Section title="Questions" collapsible>
      <p className="text-sm text-muted-foreground">
        Email{" "}
        <a
          href={`mailto:${contactEmail}`}
          className="underline underline-offset-4 text-foreground"
        >
          {contactEmail}
        </a>
        .
      </p>
    </Section>
  );
}
