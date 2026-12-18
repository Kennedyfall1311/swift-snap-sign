import { describe, expect, it } from "vitest";
import { buildProtestTerm } from "@/lib/protest-term";

describe("protest term", () => {
  it("fills the signer, the company, the place and the date", () => {
    const term = buildProtestTerm({ signerName: "Maria da Silva", signerDocument: "52998224725", personType: "PF", companyName: "Loja Exemplo Ltda", companyCnpj: "11222333000181", city: "São Paulo", state: "SP", signedAt: "2026-12-18T18:58:00Z" });
    expect(term.title).toBe("TERMO DE CIÊNCIA E RESPONSABILIDADE – PROTESTO");
    expect(term.paragraphs[0]).toBe("Eu, Maria da Silva, inscrito(a) no CPF/CNPJ nº 529.982.247-25, declaro estar ciente de que o título/documento referente à dívida assumida junto à empresa Loja Exemplo Ltda, CNPJ nº 11.222.333/0001-81, foi devidamente assinado por mim.");
    expect(term.paragraphs).toHaveLength(4);
    expect(term.place).toBe("Local: São Paulo / SP");
    expect(term.date).toBe("Data: 18/12/2026");
    expect(term.identification).toEqual(["Nome: Maria da Silva", "CPF/CNPJ: 529.982.247-25"]);
  });

  it("leaves a blank line for what is not on file", () => {
    const term = buildProtestTerm({ signerName: "Empresa X", signerDocument: "11222333000181", personType: "PJ", companyName: "Loja", companyCnpj: null, city: null, state: null, signedAt: null });
    expect(term.paragraphs[0]).toContain("inscrito(a) no CPF/CNPJ nº 11.222.333/0001-81");
    expect(term.paragraphs[0]).toContain("CNPJ nº ______");
    expect(term.place).toMatch(/^Local: _+$/);
    expect(term.date).toBe("Data: ____/____/________");
  });
});
