import type { ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { Divider } from "@astryxdesign/core/Divider";
import { Heading } from "@astryxdesign/core/Heading";
import { VStack } from "@astryxdesign/core/Layout";
import { Text } from "@astryxdesign/core/Text";
import { Theme } from "@astryxdesign/core/theme";
import "@astryxdesign/core/reset.css";
import "@astryxdesign/core/astryx.css";
import { defaultThemeSlug, themes } from "@/astryx-themes";
import { BrandLink } from "@/components/brand";
import pharmacyWorkspace from "../../../public/pharmacy-workspace.webp";

const copy = {
  login: {
    eyebrow: "Pharmacy workspace",
    title: "Sign in to Pharmix",
    footer: "New to Pharmix?",
    link: { href: "/signup", label: "Create an account" },
    photoHeading: "Your pharmacy, in one place",
    photoLead: "Manage sales, inventory and supplier accounts across your branches.",
  },
  signup: {
    eyebrow: "Owner account",
    title: "Set up your pharmacy",
    lead: "Create your owner account to add branches, invite staff and import stock.",
    footer: "Already have an account?",
    link: { href: "/login", label: "Sign in" },
    photoHeading: "Start with one pharmacy",
    photoLead: "Add your branches and manage them from the same workspace as you grow.",
  },
} as const;

export function AccountAccess({
  mode,
  children,
}: {
  mode: keyof typeof copy;
  children: ReactNode;
}) {
  const content = copy[mode];

  return (
    <Theme theme={themes[defaultThemeSlug]}>
      <main id="main" className="min-h-dvh bg-white lg:grid lg:grid-cols-2">
        <a href="#account-form" className="skip-link">
          Skip to form
        </a>
        <VStack className="min-w-0 px-6 md:px-10" hAlign="center">
          <header className="flex w-full max-w-md items-center pt-6 lg:pt-8">
            <BrandLink />
          </header>

          <VStack
            as="section"
            gap={4}
            vAlign="center"
            className="w-full max-w-md flex-1 py-10"
            aria-labelledby="account-title"
          >
            <VStack gap={1}>
              <p className="eyebrow">{content.eyebrow}</p>
              <Heading
                id="account-title"
                level={1}
                type="display-3"
                weight="bold"
                className="!text-4xl !font-extrabold tracking-tight sm:!text-5xl"
              >
                {content.title}
              </Heading>
              {"lead" in content && (
                <Text
                  as="p"
                  color="secondary"
                  className="text-body leading-relaxed text-charcoal-600"
                >
                  {content.lead}
                </Text>
              )}
            </VStack>
            <section id="account-form" tabIndex={-1} aria-label={content.title}>
              {children}
            </section>
            <Divider />
            <Text as="p" type="supporting" color="secondary">
              {content.footer}{" "}
              <Link
                href={content.link.href}
                className="font-semibold text-cobalt-700 underline-offset-4 hover:underline"
              >
                {content.link.label}
              </Link>
            </Text>
          </VStack>
        </VStack>

        <aside className="relative m-3 hidden overflow-hidden rounded-2xl bg-charcoal-900 lg:block">
          <Image
            src={pharmacyWorkspace}
            alt="A pharmacist using an inventory dashboard at the pharmacy counter"
            fill
            sizes="50vw"
            className="object-cover object-center"
          />
          <VStack
            gap={2}
            className="relative min-h-full bg-gradient-to-t from-charcoal-900 via-transparent to-transparent px-10 py-10 text-white xl:px-14"
            vAlign="end"
          >
            <Heading
              level={2}
              type="display-3"
              color="inherit"
              weight="bold"
              className="max-w-md !text-4xl !font-bold tracking-tight !text-white"
            >
              {content.photoHeading}
            </Heading>
            <Text as="p" color="inherit" className="max-w-sm text-body leading-relaxed !text-white">
              {content.photoLead}
            </Text>
          </VStack>
        </aside>
      </main>
    </Theme>
  );
}
