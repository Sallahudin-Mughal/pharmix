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
    "Manage pharmacy sales, inventory and supplier accounts across branches in Pakistan.",
  other: { "page-type": "software", "site-kind": "software" },
  applicationName: "Pharmix",
  icons: { icon: [{ url: "/brand/pharmix-mark.svg", type: "image/svg+xml", sizes: "any" }] },
};

export const viewport: Viewport = {
  themeColor: "#F5F7FB",
  colorScheme: "light",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      data-type="software"
      data-radius="soft"
      data-ground="sky"
      data-scroll-behavior="smooth"
    >
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html:
              "if(location.pathname==='/'){document.documentElement.classList.add('m-enter');setTimeout(()=>document.documentElement.classList.add('m-enter-done'),700)}",
          }}
        />
      </head>
      <body className="min-h-dvh bg-ivory-100 text-charcoal-800 antialiased">{children}</body>
    </html>
  );
}
