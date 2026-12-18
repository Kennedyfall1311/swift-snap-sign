import { formatDocument } from "./format";

export const PROTEST_TERM_TITLE = "TERMO DE CIÊNCIA E RESPONSABILIDADE – PROTESTO";
const BLANK = "______________________________";

export type ProtestTermInput = {
  signerName: string | null | undefined;
  signerDocument: string | null | undefined;
  personType: string;
  companyName: string | null | undefined;
  companyCnpj: string | null | undefined;
  city: string | null | undefined;
  state: string | null | undefined;
  signedAt: string | null | undefined;
};

/** The protest term with the signer's and the company's data filled in; a missing value stays a blank line to fill by hand. */
export function buildProtestTerm(input: ProtestTermInput) {
  const name = input.signerName?.trim() || BLANK;
  const document = input.signerDocument ? formatDocument(input.signerDocument, input.personType) : BLANK;
  const company = input.companyName?.trim() || BLANK;
  const cnpj = input.companyCnpj ? formatDocument(input.companyCnpj, "PJ") : BLANK;
  const place = [input.city?.trim(), input.state?.trim()].filter(Boolean).join(" / ") || BLANK;
  const date = input.signedAt
    ? new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeZone: "America/Sao_Paulo" }).format(new Date(input.signedAt))
    : "____/____/________";
  return {
    title: PROTEST_TERM_TITLE,
    paragraphs: [
      `Eu, ${name}, inscrito(a) no CPF/CNPJ nº ${document}, declaro estar ciente de que o título/documento referente à dívida assumida junto à empresa ${company}, CNPJ nº ${cnpj}, foi devidamente assinado por mim.`,
      "Declaro ter conhecimento de que, em caso de não pagamento do débito até a data do vencimento, a empresa credora poderá encaminhar o respectivo título a protesto junto ao Cartório competente, observadas as disposições legais aplicáveis.",
      "Estou ciente de que o protesto poderá acarretar despesas cartorárias e demais consequências legais decorrentes da inadimplência.",
      "Por estar ciente e de acordo com as informações acima, firmo o presente termo.",
    ],
    place: `Local: ${place}`,
    date: `Data: ${date}`,
    identificationTitle: "IDENTIFICAÇÃO DO CLIENTE",
    identification: [`Nome: ${name}`, `CPF/CNPJ: ${document}`],
    signatureTitle: "ASSINATURA DO CLIENTE",
  };
}
