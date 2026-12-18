import { describe, expect, it } from "vitest";
import { companyEditSchema } from "../lib/company-edit";

const input = { companyId: "aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa", companyName: "Minha Empresa", companyCnpj: "11222333000181" };
describe("edição de empresa", () => {
  it("aceita nome e CNPJ válido", () => { expect(companyEditSchema.parse(input)).toEqual(input); });
  it("recusa CNPJ inválido", () => { expect(companyEditSchema.safeParse({ ...input, companyCnpj: "11111111111111" }).success).toBe(false); });
  it("permite empresa sem CNPJ", () => { expect(companyEditSchema.parse({ ...input, companyCnpj: "" }).companyCnpj).toBe(""); });
});