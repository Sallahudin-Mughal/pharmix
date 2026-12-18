import Image from "next/image";
import Link from "next/link";

export function BrandMark({ className = "size-8" }: { className?: string }) {
  return (
    <Image src="/brand/pharmix-mark.svg" alt="" width={32} height={32} className={className} />
  );
}

export function BrandLink({ href = "/", iconOnly = false }: { href?: string; iconOnly?: boolean }) {
  return (
    <Link href={href} aria-label="Pharmix" className="inline-flex shrink-0 items-center">
      {iconOnly ? (
        <BrandMark />
      ) : (
        <Image
          src="/brand/pharmix-logo.svg"
          alt=""
          width={136}
          height={32}
          className="h-8 w-auto"
        />
      )}
    </Link>
  );
}
