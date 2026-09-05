"use client";

import { AccessDot } from "@/components/access-badge";
import { BRAND } from "@/lib/branding";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { signOut } from "firebase/auth";
import * as icons from "lucide-react";
import { toast } from "sonner";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";
import { Button } from "@/components/ui/button";
import { ThemeToggle } from "@/components/theme-toggle";
import { NAV } from "@/lib/nav";
import { hasRole, ROLE_LABEL } from "@/lib/roles-client";
import { clientAuth } from "@/lib/firebase/client";
import type { StaffRole } from "@/types";

function Icon({ name, className }: { name: string; className?: string }) {
  const Component = (icons as unknown as Record<string, icons.LucideIcon>)[name];
  return Component ? <Component className={className} /> : <icons.Circle className={className} />;
}

export function AppSidebar({
  role,
  email,
  name,
  year,
}: {
  role: StaffRole;
  email: string;
  name?: string;
  year: string;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [signingOut, setSigningOut] = useState(false);

  async function handleSignOut() {
    setSigningOut(true);
    try {
      // Clear the server cookie first. If only the client signed out, a stale
      // __session would keep the admin pages rendering until it expired.
      await fetch("/api/auth/session", { method: "DELETE" });
      await signOut(clientAuth());
      router.push("/login");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not sign out.");
      setSigningOut(false);
    }
  }

  return (
    <Sidebar>
      <SidebarHeader className="gap-0.5 px-3 py-4">
        <span className="text-base font-semibold tracking-tight">{BRAND.name}</span>
        <span className="text-xs opacity-70">{year} tournament</span>
      </SidebarHeader>

      <SidebarContent>
        {NAV.map((group) => {
          const visible = group.items.filter((item) => hasRole(role, item.minimumRole));
          if (!visible.length) return null;

          return (
            <SidebarGroup key={group.label}>
              <SidebarGroupLabel>{group.label}</SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  {visible.map((item) => {
                    const active =
                      pathname === item.href ||
                      (item.href !== "/admin" && pathname.startsWith(`${item.href}/`));

                    if (item.status === "planned") {
                      return (
                        <SidebarMenuItem key={item.href}>
                          <SidebarMenuButton
                            disabled
                            tooltip={`${item.title} — not built yet`}
                            className="cursor-default opacity-45"
                          >
                            <Icon name={item.icon} />
                            <span>{item.title}</span>
                          </SidebarMenuButton>
                        </SidebarMenuItem>
                      );
                    }

                    return (
                      <SidebarMenuItem key={item.href}>
                        {/*
                          Base UI composes with `render`, not Radix's `asChild`
                          — the children below are merged into the <Link/>.
                        */}
                        <SidebarMenuButton
                          render={<Link href={item.href} />}
                          isActive={active}
                          tooltip={item.title}
                        >
                          <Icon name={item.icon} />
                          <span>{item.title}</span>
                          {/*
                            The same requirement the page's own badge names.
                            Both read `item.minimumRole`, so they cannot
                            disagree with each other — only with the guard, and
                            `verify:nav` is what catches that.
                          */}
                          <AccessDot level={item.minimumRole} />
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                    );
                  })}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          );
        })}
      </SidebarContent>

      <SidebarFooter className="gap-2 px-3 py-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium">{name ?? email}</p>
          <p className="truncate text-xs opacity-70">{ROLE_LABEL[role]}</p>
        </div>
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            className="flex-1 justify-start"
            onClick={handleSignOut}
            disabled={signingOut}
          >
            <icons.LogOut className="size-4" />
            {signingOut ? "Signing out…" : "Sign out"}
          </Button>
          <ThemeToggle />
        </div>
      </SidebarFooter>
    </Sidebar>
  );
}
