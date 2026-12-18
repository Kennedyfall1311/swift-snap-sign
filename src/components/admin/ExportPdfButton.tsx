import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Download, FileDown, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { getPrivateFileUrl } from "@/lib/admin.functions";
import { deliverFile } from "@/lib/download";
import { formatDateTime } from "@/lib/format";
import { buildProtestTerm } from "@/lib/protest-term";
import { settingsQuery } from "@/lib/queries";
import type { SignatureSelection } from "./SignatureRow";

/**
 * Builds the PDF of one signed signature (attached documents + protest term).
 * The file is prepared first and downloaded on a second tap, because phones refuse a download that starts after a long wait.
 */
export function ExportPdfButton({ client, signature, compact = false }: SignatureSelection & { compact?: boolean }) {
  const qc = useQueryClient();
  const getUrl = useServerFn(getPrivateFileUrl);
  const [busy, setBusy] = useState(false);
  const [file, setFile] = useState<{ blob: Blob; name: string } | null>(null);

  async function load(bucket: "documents" | "signature-marks", path: string) {
    const { url } = await getUrl({ data: { bucket, path } });
    const response = await fetch(url);
    if (!response.ok) throw new Error("Arquivo indisponível");
    return new Uint8Array(await response.arrayBuffer());
  }

  async function prepare() {
    setBusy(true);
    try {
      const [settings, { buildSignaturePdf }] = await Promise.all([qc.ensureQueryData(settingsQuery), import("@/lib/signature-pdf")]);
      const attachments = [];
      for (const doc of signature.signature_documents ?? []) attachments.push({ name: doc.file_name, type: doc.content_type, bytes: await load("documents", doc.storage_path) });
      const mark = signature.signature_path ? await load("signature-marks", signature.signature_path) : null;
      const term = buildProtestTerm({
        signerName: signature.signer_name ?? client.name,
        signerDocument: signature.signer_document ?? signature.signer_cpf ?? client.cpf,
        personType: client.tipo_pessoa,
        companyName: settings.company_name,
        companyCnpj: settings.company_cnpj,
        city: client.cidade,
        state: client.uf,
        signedAt: signature.signed_at,
      });
      const { bytes, skipped } = await buildSignaturePdf({
        attachments,
        mark,
        term,
        footer: [`Assinado eletronicamente em ${formatDateTime(signature.signed_at)} · IP ${signature.ip_address ?? "—"}`, `Identificador da assinatura: ${signature.id}`],
      });
      const safeName = client.name.normalize("NFD").replace(/\p{M}/gu, "").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "cliente";
      setFile({ blob: new Blob([new Uint8Array(bytes)], { type: "application/pdf" }), name: `assinatura-${safeName}-${signature.id.slice(0, 8)}.pdf` });
      if (skipped.length) toast.warning(`Não foi possível incluir: ${skipped.join(", ")}`);
      else toast.success("PDF pronto para baixar");
      if (!settings.company_cnpj) toast.info("Cadastre o CNPJ da empresa em Configurações para ele sair preenchido no termo");
    } catch {
      toast.error("Não foi possível gerar o PDF");
    } finally {
      setBusy(false);
    }
  }

  if (signature.status !== "ASSINADO") return null;
  const label = file ? "Baixar PDF" : busy ? "Gerando PDF…" : "Exportar PDF";
  const icon = busy ? <Loader2 className="animate-spin" /> : file ? <Download /> : <FileDown />;
  const onClick = file ? () => void deliverFile(file.blob, file.name) : prepare;

  if (compact)
    return (
      <Button variant={file ? "default" : "ghost"} size="icon" title={label} aria-label={label} disabled={busy} onClick={onClick}>
        {icon}
      </Button>
    );
  return (
    <Button variant={file ? "default" : "outline"} className="w-full gap-2" disabled={busy} onClick={onClick}>
      {icon} {label}
    </Button>
  );
}
