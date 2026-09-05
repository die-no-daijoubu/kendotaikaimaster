import { BRAND } from "@/lib/branding";
import { brandOverrideCss } from "@/lib/brand-runtime";
import type { Metadata, Viewport } from "next";
import { Archivo, Roboto } from "next/font/google";
import "./globals.css";
import { cn } from "@/lib/utils";
import { ThemeProvider } from "@/components/theme-provider";
import { Toaster } from "@/components/ui/sonner";

/**
 * Two faces, and the split is the point.
 *
 * **Roboto reads; Archivo announces.** Everything that is information — a
 * table of divisions, a bracket, a price, a form label — is Roboto, because a
 * face with opinions is a face that gets in the way of a number somebody is
 * checking in a gym. Everything that is *structure* — the hero, a band's
 * heading, a section label — is Archivo, whose squarer forms and tighter
 * apertures give a page its voice at 32px and are invisible at 13px.
 *
 * Replaced Geist, which is a good face and was doing both jobs; one face doing
 * both jobs is what makes two deployments of this app look like the same
 * website, which is the thing this change exists to stop.
 *
 * **Both are variable and subset to latin**, so the pair costs one more
 * stylesheet and no extra weights. `--font-display` is consumed by
 * `--font-heading` in globals.css rather than directly, so a deployment that
 * wants one face everywhere points that token back at `--font-sans` and
 * changes nothing else.
 */
const roboto = Roboto({ subsets: ["latin"], variable: "--font-sans", display: "swap" });
const archivo = Archivo({ subsets: ["latin"], variable: "--font-display", display: "swap" });

export const metadata: Metadata = {
  title: {
    default: BRAND.longName,
    template: `%s · ${BRAND.name}`,
  },
  description:
    `${BRAND.longName} — registration, schedule, brackets and results.`,
  /**
   * Installable on a phone.
   *
   * `appleWebApp` emits the Apple meta tags; Next emits the Android
   * `mobile-web-app-capable` alongside them, and links the manifest and the
   * generated apple-icon. This app is read on phones in a hall by people in
   * bogu, which is the environment it has to be good in.
   */
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    title: BRAND.name,
    // The header is a committed dark panel, so the status bar should sit on it
    // rather than draw a light strip above it.
    statusBarStyle: "black-translucent",
  },
};

/**
 * Separate from `metadata` because Next requires it: `themeColor` and
 * `viewport` moved out of the metadata export and warn at build time if left
 * there.
 */
export const viewport: Viewport = {
  // Matches --brand-primary's compiled default, like the manifest.
  themeColor: "#1b2a5e",
};

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  // The palette a deployment chose, or nothing at all. See lib/brand-runtime.ts.
  const brandCss = await brandOverrideCss();

  return (
    // suppressHydrationWarning is required by next-themes: it writes the
    // theme class onto <html> before React hydrates, which is the whole
    // point (no flash of the wrong theme) but looks like a mismatch.
    <html
      lang="en"
      suppressHydrationWarning
      className={cn("font-sans", roboto.variable, archivo.variable)}
    >
      <head>{brandCss && <style dangerouslySetInnerHTML={{ __html: brandCss }} />}</head>
      <body>
        <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
          {children}
          <Toaster richColors closeButton />
        </ThemeProvider>
      </body>
    </html>
  );
}
