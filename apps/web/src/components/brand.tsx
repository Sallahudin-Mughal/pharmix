import Link from "next/link";

export function BrandMark({ className = "size-8" }: { className?: string }) {
  return (
    <span
      className={`flex items-center justify-center rounded-[10px] bg-cobalt-glow shadow-cobalt ${className}`}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 24 24"
        className="size-4 text-white"
        fill="none"
        stroke="currentColor"
        strokeWidth={2.4}
        strokeLinecap="round"
      >
        <path d="M12 6v12M6 12h12" />
      </svg>
    </span>
  );
}

export function BrandLink({ href = "/" }: { href?: string }) {
  return (
    <Link href={href} className="flex items-center gap-2.5">
      <BrandMark />
      <span className="text-[17px] font-bold tracking-tight text-charcoal-900">Pharmix</span>
    </Link>
  );
}
