import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  frozenColumn,
} from "@/components/ui/frozen-column";
import { requireAdmin, requireGlobalAdmin } from "@/lib/roles";
import { hasRole, ROLE_DESCRIPTION, ROLE_LABEL, STAFF_ROLES } from "@/lib/roles-client";
import { NAV } from "@/lib/nav";
import { COLLECTIONS, KEY_FEATURES, MAIL_FLOWS, SPECIAL_URLS } from "@/lib/system-info";
import { getTournamentYear, mailPause } from "@/lib/config";
import { describePause } from "@/lib/mail-policy";
import { configuredEnv } from "@/lib/paypal";
import { mayTakePayment } from "@/lib/rehearsal";
import { firestoreReachable } from "@/lib/setup-status";
import { cn } from "@/lib/utils";
import { STAFF_ROLE_RANK, type StaffRole } from "@/types";

export const metadata = { title: "System info" };

/**
 * The permissions matrix, the data model, and the reasons behind decisions
 * that would otherwise be rediscovered the hard way.
 *
 * Everything here is rendered from the same modules the app enforces with —
 * the matrix comes from `lib/nav.ts`, the roles from `lib/roles-client.ts` —
 * so this page cannot document access rules that differ from the real ones.
 *
 * It shows only what the viewer's own role permits.
 */
export default async function SystemInfoPage() {
  const guard = await requireAdmin();
  if (!guard.ok) return null;

  const role = guard.session.staff!.role;
  const year = await getTournamentYear();
  const isAdmin = hasRole(role, "admin");
  /**
   * Whoever runs this deployment, as opposed to whoever is holding admin right
   * now.
   *
   * **`requireGlobalAdmin()` and not `hasRole(role, "admin")`**, and the
   * difference is who runs the deployment, and the reason this is not merely
   * admin: an event may grant admin to any stranger who picks it from the bar,
   * and the two cards below this line hold other evaluators' contact details
   * and the deployment's own configuration. `requireGlobalAdmin` is satisfied
   * only by a real signed-in staff session, which is exactly the distinction
   * that matters here — see its note.
   */
  const isOwner = (await requireGlobalAdmin()).ok;
  const firestoreOk = await firestoreReachable();
  /**
   * The two switches that decide whether the app can actually take a
   * registration.
   *
   * Both were off four days before the window opened and **neither was visible
   * anywhere in the app**: mail had been paused since a test pass, which
   * would have shut the form to everybody, since the registrant's way in is an
   * emailed link; and `PAYPAL_ENV` was still `sandbox`, which is not a
   * misconfiguration any screen could show — test credentials are real
   * credentials, so everything downstream worked and pointed at a gateway that
   * cannot charge a real card.
   *
   * They are read here rather than remembered, so the answer to "are we ready"
   * is a page an organizer can open rather than a question for whoever last
   * touched the deployment.
   */
  const mail = describePause(await mailPause());
  const paypalEnv = configuredEnv();
  const liveYearPayable = mayTakePayment(year, paypalEnv);

  const visibleCollections = COLLECTIONS.filter((c) => hasRole(role, c.minimumRole));
  const visibleUrls = SPECIAL_URLS.filter((u) => hasRole(role, u.minimumRole));

  return (
    <main className="mx-auto max-w-5xl space-y-8 p-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">System info</h1>
        <p className="text-sm text-muted-foreground">
          Shown as <strong>{ROLE_LABEL[role]}</strong>. Sections above this role are hidden.
        </p>
      </header>

      {/*
        Environment — **the deployment's own people only**, and that is a fix too.

        It names the Firebase project, the Firestore region, the deployment's
        mail and payment posture, and the active event key — which inside a
        event with an id of its own is that id. None of it is actionable by an
        admin: pausing mail and moving PayPal to live are things the person who
        runs the deployment does, and the one fact an admin has to act on — mail
        being held — already shouts at the top of the dashboard. To everybody
        else it is a deployment's private plumbing.
      */}
      {isOwner && (
        <Card>
          <CardHeader>
            <CardTitle>Environment</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-[10rem_1fr]">
              <dt className="text-sm text-muted-foreground">Firebase project</dt>
              <dd className="font-mono text-sm">taikai-example</dd>
              <dt className="text-sm text-muted-foreground">Firestore</dt>
              <dd className="text-sm">
                {firestoreOk ? (
                  <span className="text-success">Reachable</span>
                ) : (
                  <span className="text-destructive">Not reachable</span>
                )}
              </dd>
              <dt className="text-sm text-muted-foreground">Active year</dt>
              <dd className="font-mono text-sm">{year}</dd>
              <dt className="text-sm text-muted-foreground">Rules</dt>
              <dd className="text-sm">
                Deny-all. Every read and write goes through the Admin SDK server-side.
              </dd>

              <dt className="text-sm text-muted-foreground">Mail</dt>
              <dd className="text-sm">
                {mail === "live" ? (
                  <span className="text-success">Live — messages are being sent</span>
                ) : (
                  <span className="text-destructive">
                    {mail}. Registration cannot work with mail off — the way in is an emailed
                    link.
                  </span>
                )}
              </dd>

              <dt className="text-sm text-muted-foreground">Payments</dt>
              <dd className="text-sm">
                {liveYearPayable ? (
                  <span className="text-success">
                    PayPal <span className="font-mono">{paypalEnv}</span> — {year} can be paid
                  </span>
                ) : (
                  <span className="text-destructive">
                    PayPal <span className="font-mono">{paypalEnv}</span> — nobody can pay for
                    a {year} registration. The form will take entries and every one of them will
                    stop at checkout.
                  </span>
                )}
              </dd>
            </dl>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Who can see what</CardTitle>
          <CardDescription>
            Four roles. Each can do everything the role below it can, and more. Every screen
            checks the role again when it loads, so what is shown never decides what is allowed.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className={cn("w-32", frozenColumn)}>Role</TableHead>
                <TableHead className="w-16">Rank</TableHead>
                <TableHead>What it can do</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {STAFF_ROLES.map((r) => (
                <TableRow key={r}>
                  <TableCell className={cn("font-medium", frozenColumn)}>
                    {ROLE_LABEL[r]}
                    {r === role && (
                      <Badge variant="secondary" className="ml-2">
                        you
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell className="font-mono text-sm">{STAFF_ROLE_RANK[r]}</TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    {ROLE_DESCRIPTION[r]}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <p className="mt-4 text-sm text-muted-foreground">
            Registrants and club contacts are not on this ladder. They sign in separately, and
            see only their own entry or their own club.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Permissions matrix</CardTitle>
          <CardDescription>
            The lowest role that can open each screen. Read from the same list the sidebar is
            built from.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          {NAV.map((group) => (
            <div key={group.label}>
              <h3 className="mb-2 text-sm font-semibold">{group.label}</h3>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className={cn("w-48", frozenColumn)}>Page</TableHead>
                    <TableHead className="w-48">Path</TableHead>
                    <TableHead className="w-28">Needs</TableHead>
                    <TableHead>Purpose</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {group.items.map((item) => (
                    <TableRow key={item.href} className={hasRole(role, item.minimumRole) ? "" : "opacity-50"}>
                      <TableCell className={cn("font-medium", frozenColumn)}>
                        {item.title}
                        {item.status === "planned" && (
                          <Badge variant="outline" className="ml-2 font-normal">
                            not built
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell className="font-mono text-xs">{item.href}</TableCell>
                      <TableCell className="text-sm">
                        {ROLE_LABEL[item.minimumRole as StaffRole]}
                      </TableCell>
                      <TableCell className="text-sm text-muted-foreground">
                        {item.description}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ))}
        </CardContent>
      </Card>

      {isAdmin && (
        <Card>
          <CardHeader>
            <CardTitle>Access</CardTitle>
            <CardDescription>Three audiences, three separate credentials.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <div>
              <p className="font-medium">Organizers — Google sign-in</p>
              <p className="text-muted-foreground">
                A <code className="font-mono text-xs">users/&#123;email&#125;</code> document must
                exist and be active. On a first sign-in with no document, the{" "}
                <code className="font-mono text-xs">ALLOWED_EMAILS</code> environment variable can
                create one — it accepts <code className="font-mono text-xs">email:role</code> pairs
                and only ever creates. Once the document exists, Firestore is authoritative:
                removing someone from that variable does not demote them.
              </p>
            </div>
            <div>
              <p className="font-medium">Registrants — email link</p>
              <p className="text-muted-foreground">
                Passwordless sign-in to the address on their registration. Requires a verified
                email, which email-link sign-in provides and a self-serve password signup does not.
              </p>
            </div>
            <div>
              <p className="font-medium">Dojo representatives — signed link</p>
              <p className="text-muted-foreground">
                No account. The emailed link is the credential and is meant to be shared with
                co-leads. Only its SHA-256 is stored, and rotating it invalidates every outstanding
                link for that dojo.
              </p>
            </div>
          </CardContent>
        </Card>
      )}

      {isAdmin && (
        <Card>
          <CardHeader>
            <CardTitle>What sends an email</CardTitle>
            <CardDescription>
              Every email the app sends: the screen and button that trigger it, and who receives
              it.{" "}
              <Link href="/admin/mail-preview" className="underline">
                Preview the templates
              </Link>
              .
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className={cn("w-44", frozenColumn)}>Flow</TableHead>
                  <TableHead className="w-52">Screen / button</TableHead>
                  <TableHead>Trigger</TableHead>
                  <TableHead className="w-56">Recipient</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {MAIL_FLOWS.map((m) => (
                  <TableRow key={m.flow} className={m.implemented ? "" : "opacity-60"}>
                    <TableCell className={cn("font-mono text-xs", frozenColumn)}>
                      {m.flow}
                      {!m.implemented && (
                        <Badge variant="outline" className="ml-2 font-normal">
                          not built
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell className="text-sm">{m.screen}</TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {m.trigger}
                      {m.note && <p className="mt-1 text-xs">{m.note}</p>}
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">{m.recipient}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {visibleUrls.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Special and unlisted URLs</CardTitle>
            <CardDescription>
              Anything not reachable from ordinary navigation is recorded here the moment it exists.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className={cn("w-44", frozenColumn)}>Path</TableHead>
                  <TableHead className="w-52">Access</TableHead>
                  <TableHead>Notes</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visibleUrls.map((u) => (
                  <TableRow key={u.path}>
                    <TableCell className={cn("font-mono text-xs", frozenColumn)}>{u.path}</TableCell>
                    <TableCell className="text-sm">{u.access}</TableCell>
                    <TableCell className="text-sm text-muted-foreground">{u.note}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Firestore collections</CardTitle>
          <CardDescription>
            Root collections survive a year being wiped. Year-scoped data nests under{" "}
            <code className="font-mono text-xs">tournaments/&#123;year&#125;</code>.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className={cn("w-72", frozenColumn)}>Path</TableHead>
                <TableHead>Contents</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visibleCollections.map((c) => (
                <TableRow key={c.path}>
                  <TableCell className={cn("align-top", frozenColumn)}>
                    <span className="font-mono text-xs">{c.path}</span>
                    <Badge variant="outline" className="ml-2 font-normal">
                      {c.scope}
                    </Badge>
                  </TableCell>
                  <TableCell className="space-y-1 text-sm">
                    <p>{c.summary}</p>
                    {c.note && <p className="text-muted-foreground">{c.note}</p>}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Key features</CardTitle>
          <CardDescription>What the app does, in the order somebody meets it.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          {KEY_FEATURES.map((d) => (
            <div key={d.title} className="space-y-1">
              <h3 className="text-sm font-semibold">{d.title}</h3>
              <p className="text-sm leading-relaxed text-muted-foreground">{d.body}</p>
            </div>
          ))}
        </CardContent>
      </Card>
    </main>
  );
}
