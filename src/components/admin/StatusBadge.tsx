import { cn } from "@/lib/utils";

import type { DisplayStatus as Status } from "@/lib/signature-rules";

const styles: Record<Status, string> = {
  PENDENTE: "bg-pending-soft text-pending-ink",
  ASSINADO: "bg-ok-soft text-ok-ink",
  CANCELADO: "bg-danger-soft text-danger-ink",
  EXPIRADO: "bg-muted text-muted-foreground",
};
const dots: Record<Status, string> = {
  PENDENTE: "bg-pending",
  ASSINADO: "bg-ok",
  CANCELADO: "bg-danger",
  EXPIRADO: "bg-muted-foreground",
};
const labels: Record<Status, string> = {
  PENDENTE: "Pendente",
  ASSINADO: "Assinado",
  CANCELADO: "Cancelado",
  EXPIRADO: "Expirado",
};

export function StatusBadge({ status, className }: { status: Status; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold",
        styles[status],
        className,
      )}
    >
      <span className={cn("size-1.5 rounded-full", dots[status])} />
      {labels[status]}
    </span>
  );
}
