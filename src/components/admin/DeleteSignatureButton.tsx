import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { deleteSignature } from "@/lib/admin.functions";
import type { SignatureSelection } from "./SignatureRow";

/** Only signatures that were not signed yet can be deleted; the server enforces it too. */
export function DeleteSignatureButton({ client, signature, onDeleted }: SignatureSelection & { onDeleted?: () => void }) {
  const qc = useQueryClient();
  const remove = useServerFn(deleteSignature);
  const mutation = useMutation({
    mutationFn: () => remove({ data: { signatureId: signature.id } }),
    onSuccess: () => {
      toast.success("Assinatura excluída");
      onDeleted?.();
    },
    onError: (error) => toast.error(error instanceof Error && error.message ? error.message : "Não foi possível excluir"),
    onSettled: () => qc.invalidateQueries({ queryKey: ["clients"] }),
  });

  if (signature.status === "ASSINADO") return null;
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="ghost" size="icon" title="Excluir assinatura" aria-label="Excluir assinatura" disabled={mutation.isPending} className="text-muted-foreground hover:text-danger">
          <Trash2 />
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Excluir esta assinatura?</AlertDialogTitle>
          <AlertDialogDescription>
            "{signature.title}" de {client.name} ainda não foi assinada. O link deixa de funcionar e os documentos anexados são apagados. Esta ação não pode ser desfeita.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancelar</AlertDialogCancel>
          <AlertDialogAction onClick={() => mutation.mutate()}>Excluir</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
