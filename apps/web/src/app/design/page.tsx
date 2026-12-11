import type { Metadata } from "next";

import { ComponentStudy } from "@/features/design-study/component-study";

export const metadata: Metadata = {
  title: "Design system",
  description:
    "Soft UI component study: ivory surfaces, charcoal ink, one cobalt accent. Extracted from the Pharmix design reference.",
};

export default function DesignPage() {
  return <ComponentStudy />;
}
