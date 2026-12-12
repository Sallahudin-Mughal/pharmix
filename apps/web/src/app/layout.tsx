import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";

// Design tokens first (single source of values), then the app base layer.
import "@pharmix/ui/tokens.css";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "Pharmix — calm pharmacy software",
    template: "%s · Pharmix",
  },
  description:
    "Retail and wholesale pharmacy management for Pakistani pharmacies. Inventory, POS and accounts on one calm ivory-and-cobalt surface.",
  applicationName: "Pharmix",
};

export const viewport: Viewport = {
  themeColor: "#F5F4E9",
  colorScheme: "light",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" data-scroll-behavior="smooth">
      <body className="min-h-dvh bg-ivory-100 text-charcoal-800 antialiased">{children}</body>
    </html>
  );
}
