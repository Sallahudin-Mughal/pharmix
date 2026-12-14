import { LoadingSkeleton } from "@/components/ui/skeleton";

export default function Loading() {
  return (
    <LoadingSkeleton
      label="Loading Super Admin"
      toolbar
      className="mx-auto max-w-7xl px-4 py-6 sm:px-6"
    />
  );
}
