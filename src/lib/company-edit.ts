import { z } from "zod";
import { isValidCNPJ } from "./format";

export const companyEditSchema = z.object({
  companyId: z.string().uuid(),
  companyName: z.string().trim().min(2).max(160),
  companyCnpj: z.string().refine((value) => !value || (/^\d{14}$/.test(value) && isValidCNPJ(value)), "CNPJ da empresa inválido."),
});
export type CompanyEdit = z.infer<typeof companyEditSchema>;