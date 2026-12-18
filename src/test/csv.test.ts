import { describe, expect, it } from "vitest";
import { detectCsvDelimiter, parseCsvLine } from "@/lib/csv";
import { buildWhatsAppUrl } from "@/lib/format";

describe("client import file", () => {
  it("keeps commas inside values when the file is separated by semicolons", () => {
    const header = "codigo;nome;endereco;uf";
    const delimiter = detectCsvDelimiter(header);
    expect(parseCsvLine("001;Maria;Rua Exemplo, 10;SP", delimiter)).toEqual(["001", "Maria", "Rua Exemplo, 10", "SP"]);
  });

  it("reads comma-separated files with quoted values", () => {
    const delimiter = detectCsvDelimiter("codigo,nome,endereco,uf");
    expect(parseCsvLine('001,Maria,"Rua Exemplo, 10",SP', delimiter)).toEqual(["001", "Maria", "Rua Exemplo, 10", "SP"]);
  });
});

describe("WhatsApp link", () => {
  it("fills the client name and link and adds Brazil's country code", () => {
    const url = buildWhatsAppUrl("(11) 98888-7777", "Olá, {NOME}: {LINK}", "Ana", "https://x.test/assinar/abc");
    expect(url).toBe(`https://wa.me/5511988887777?text=${encodeURIComponent("Olá, Ana: https://x.test/assinar/abc")}`);
  });

  it("gives no link for a phone that cannot receive messages", () => {
    expect(buildWhatsAppUrl("", "x", "Ana", "l")).toBeNull();
    expect(buildWhatsAppUrl("12345", "x", "Ana", "l")).toBeNull();
  });
});
