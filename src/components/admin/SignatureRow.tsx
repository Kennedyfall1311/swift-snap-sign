import { Copy, Eye, MessageCircle } from "lucide-react";
import { toast } from "sonner";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { PhotoThumb } from "./PhotoThumb";
import { StatusBadge } from "./StatusBadge";
import { ExportPdfButton } from "./ExportPdfButton";
import { DeleteSignatureButton } from "./DeleteSignatureButton";
import { buildWhatsAppUrl, formatDateTime, formatDocument, signLinkUrl } from "@/lib/format";
import { displayStatus } from "@/lib/signature-rules";
import { settingsQuery, type ClientWithSignatures, type SignatureWithDocuments } from "@/lib/queries";

export type SignatureSelection = { client: ClientWithSignatures; signature: SignatureWithDocuments };

export function SignatureRow({ client, signature, onView }: SignatureSelection & { onView: (selection: SignatureSelection) => void }) {
  const { data: settings } = useQuery(settingsQuery);
  const status = displayStatus(signature);
  // An expired link no longer opens, so it is not offered for copying or sending.
  const pending = status === "PENDENTE";
  const url = pending ? signLinkUrl(signature.token) : "";

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Link copiado");
    } catch {
      toast.error("Não foi possível copiar o link");
    }
  }

  const whatsAppUrl = pending && settings ? buildWhatsAppUrl(client.phone, settings.whatsapp_message, client.name, url) : null;

  return (
    <div className="flex min-w-0 items-center gap-3 px-4 py-3.5 sm:gap-4 sm:px-5">
      <PhotoThumb path={signature.photo_path} onClick={() => onView({ client, signature })} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold">{signature.title}</p>
        <p className="truncate text-xs text-muted-foreground">{client.name} · {client.codigo} · {formatDocument(client.cpf, client.tipo_pessoa)}</p>
        <div className="mt-1 flex flex-wrap items-center gap-2 sm:hidden">
          <StatusBadge status={status} />
          <span className="text-xs text-muted-foreground">{formatDateTime(signature.signed_at ?? signature.created_at)}</span>
        </div>
      </div>
      <StatusBadge status={status} className="hidden shrink-0 sm:inline-flex" />
      <span className="hidden w-32 shrink-0 text-right text-xs text-muted-foreground md:block">{formatDateTime(signature.signed_at ?? signature.created_at)}</span>
      <div className="flex shrink-0 items-center gap-0.5">
        {pending && <>
          <Button variant="ghost" size="icon" title="Copiar link" aria-label="Copiar link" onClick={copyLink}><Copy /></Button>
          {whatsAppUrl ? (
            <Button asChild variant="ghost" size="icon" title="Enviar pelo WhatsApp">
              <a href={whatsAppUrl} target="_blank" rel="noopener noreferrer" aria-label="Enviar pelo WhatsApp"><MessageCircle /></a>
            </Button>
          ) : (
            <Button variant="ghost" size="icon" title="Enviar pelo WhatsApp" aria-label="Enviar pelo WhatsApp" onClick={() => toast.error("Cadastre um telefone válido para enviar pelo WhatsApp")}><MessageCircle /></Button>
          )}
        </>}
        <ExportPdfButton client={client} signature={signature} compact />
        <Button variant="ghost" size="icon" title="Visualizar assinatura" aria-label="Visualizar assinatura" onClick={() => onView({ client, signature })}><Eye /></Button>
        <DeleteSignatureButton client={client} signature={signature} />
      </div>
    </div>
  );
}