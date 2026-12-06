import { initials } from "@/lib/format";
import { cn } from "@/lib/utils";

export function BrokerAvatar({
  name,
  photoUrl,
  className,
}: {
  name: string;
  photoUrl?: string | null;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-secondary text-xs font-semibold text-primary ring-1 ring-border",
        className,
      )}
    >
      {photoUrl ? (
        <img src={photoUrl} alt={name} className="size-full object-cover" />
      ) : (
        <span>{initials(name)}</span>
      )}
    </span>
  );
}
