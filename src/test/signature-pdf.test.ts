import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { buildSignaturePdf } from "@/lib/signature-pdf";
import { buildProtestTerm } from "@/lib/protest-term";

const term = buildProtestTerm({ signerName: "Maria da Silva", signerDocument: "52998224725", personType: "PF", companyName: "Loja Exemplo", companyCnpj: "11222333000181", city: "São Paulo", state: "SP", signedAt: "2026-12-18T18:58:00Z" });

describe("signature PDF", () => {
  it("puts the attached documents first and the term on the last page", async () => {
    const attached = await PDFDocument.create();
    attached.addPage([300, 400]);
    attached.addPage([300, 400]);
    const { bytes, skipped } = await buildSignaturePdf({ attachments: [{ name: "contrato.pdf", type: "application/pdf", bytes: await attached.save() }], mark: null, term, footer: ["Identificador: x"] });
    const result = await PDFDocument.load(bytes);
    expect(skipped).toEqual([]);
    expect(result.getPageCount()).toBe(3);
    expect(result.getPage(0).getWidth()).toBe(300);
    expect(Math.round(result.getPage(2).getWidth())).toBe(595);
  });

  it("still exports the term when a document cannot be read", async () => {
    const { bytes, skipped } = await buildSignaturePdf({ attachments: [{ name: "quebrado.pdf", type: "application/pdf", bytes: new Uint8Array([1, 2, 3]) }], mark: null, term, footer: [] });
    expect(skipped).toEqual(["quebrado.pdf"]);
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(2);
  });
});
