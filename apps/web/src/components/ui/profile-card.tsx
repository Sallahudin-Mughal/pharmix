import { cn } from "@/lib/cn";

export interface ProfileCardProps {
  name: string;
  role: string;
  bio?: string;
  initials?: string;
  className?: string;
}

export function ProfileCard({ name, role, bio, initials, className }: ProfileCardProps) {
  const monogram =
    initials ??
    name
      .split(" ")
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase())
      .join("");

  return (
    <div className={cn("surface p-6", className)}>
      <div className="flex items-center gap-4">
        <span
          className="flex size-14 shrink-0 items-center justify-center rounded-pill bg-cobalt-glow text-[17px] font-bold text-white shadow-cobalt"
          aria-hidden="true"
        >
          {monogram}
        </span>
        <div className="min-w-0">
          <p className="truncate text-h3 font-semibold text-charcoal-900">{name}</p>
          <p className="truncate text-small text-charcoal-600">{role}</p>
        </div>
      </div>

      {bio ? <p className="mt-4 text-small leading-relaxed text-charcoal-600">{bio}</p> : null}
    </div>
  );
}
