import { describe, expect, it } from "vitest";
import { MAX_DOCUMENTS_TOTAL_BYTES, dataUrlBytes, displayStatus, documentsWithinLimit, signerDocumentDiffers } from "@/lib/signature-rules";

const now = new Date("2026-12-18T12:00:00Z");

describe("signature status shown in the panel", () => {
  it("shows a pending request past its deadline as expired", () => {
    expect(displayStatus({ status: "PENDENTE", expires_at: "2026-12-17T12:00:00Z" }, now)).toBe("EXPIRADO");
  });
  it("keeps a pending request pending while the deadline has not passed or does not exist", () => {
    expect(displayStatus({ status: "PENDENTE", expires_at: "2026-12-19T12:00:00Z" }, now)).toBe("PENDENTE");
    expect(displayStatus({ status: "PENDENTE", expires_at: null }, now)).toBe("PENDENTE");
  });
  it("never shows a signed request as expired", () => {
    expect(displayStatus({ status: "ASSINADO", expires_at: "2026-12-17T12:00:00Z" }, now)).toBe("ASSINADO");
  });
});

describe("documents of one request", () => {
  it("measures the file inside a data URL", () => {
    expect(dataUrlBytes("data:application/pdf;base64,JVBERi0=")).toBe(5);
  });
  it("accepts up to 20 MB in total and refuses more", () => {
    expect(MAX_DOCUMENTS_TOTAL_BYTES).toBe(20 * 1024 * 1024);
    const tenMb = `data:application/pdf;base64,${"A".repeat((10 * 1024 * 1024 * 4) / 3 + 1)}`;
    expect(documentsWithinLimit([tenMb, tenMb.slice(0, -8)])).toBe(true);
    expect(documentsWithinLimit([tenMb, tenMb, tenMb])).toBe(false);
  });
});

describe("document typed by the signer", () => {
  it("flags a CPF different from the registration, ignoring punctuation", () => {
    expect(signerDocumentDiffers("529.982.247-25", "52998224725")).toBe(false);
    expect(signerDocumentDiffers("11144477735", "52998224725")).toBe(true);
    expect(signerDocumentDiffers(null, "52998224725")).toBe(false);
  });
});
