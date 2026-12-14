import { LoadingSkeleton } from "@/components/ui/skeleton";

const routes = {
  "/app": { label: "Loading dashboard", variant: "dashboard" },
  "/app/pos": { label: "Loading Retail POS", variant: "products" },
  "/app/wholesale": { label: "Loading wholesale", variant: "form" },
  "/app/settings": { label: "Loading settings", variant: "form" },
  "/app/onboarding": { label: "Loading onboarding", variant: "form" },
} as const;

export function WorkspaceSkeleton({ pathname }: { pathname: string }) {
  const layout = routes[pathname as keyof typeof routes] ?? { label: "Loading workspace" };
  return <LoadingSkeleton {...layout} toolbar />;
}
