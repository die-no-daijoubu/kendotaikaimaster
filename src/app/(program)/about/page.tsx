import { redirect } from "next/navigation";

/**
 * `/about` is the landing page now.
 *
 * The two had grown most of the way into each other — the same dates, the same
 * registration state, and a division list on `/` that `/about` did not have —
 * so the organizer asked for one page. `/` won because it is the address on the
 * QR code and the one people are given.
 *
 * This stays as a redirect rather than being deleted: `/about` is printed,
 * linked and bookmarked, and a 404 on it would be a broken promise rather than
 * a tidy repository. The menu's About entry points at `/` directly, so nothing
 * in the app relies on this hop — it is only for links made before today.
 */
export default function AboutPage() {
  redirect("/");
}
