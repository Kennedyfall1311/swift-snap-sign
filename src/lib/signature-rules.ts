import { onlyDigits } from "./format";

/** All documents of one request travel in a single upload, so their sum is capped as well as each file. */
export const MAX_DOCUMENTS_TOTAL_BYTES = 20 * 1024 * 1024;

/** Size in bytes of the file inside a base64 data URL. */
export function dataUrlBytes(dataUrl: string) {
  const base64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
  const padding = base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0;
  return Math.max(0, Math.floor((base64.length * 3) / 4) - padding);
}

export function documentsWithinLimit(dataUrls: string[]) {
  return dataUrls.reduce((sum, data) => sum + dataUrlBytes(data), 0) <= MAX_DOCUMENTS_TOTAL_BYTES;
}

export type DisplayStatus = "PENDENTE" | "ASSINADO" | "CANCELADO" | "EXPIRADO";

/** A pending request whose deadline passed can no longer be signed, so the panel shows it as expired. */
export function displayStatus(signature: { status: string; expires_at: string | null }, now = new Date()): DisplayStatus {
  if (signature.status === "PENDENTE" && signature.expires_at && new Date(signature.expires_at) < now) return "EXPIRADO";
  return signature.status as DisplayStatus;
}

/** True when the CPF/CNPJ typed by the signer is not the one on the client's registration. */
export function signerDocumentDiffers(signerDocument: string | null | undefined, registeredDocument: string) {
  const typed = onlyDigits(signerDocument ?? "");
  return typed.length > 0 && typed !== onlyDigits(registeredDocument);
}
