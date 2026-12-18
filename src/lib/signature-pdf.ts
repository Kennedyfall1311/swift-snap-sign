import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import type { buildProtestTerm } from "./protest-term";

export type PdfAttachment = { name: string; type: string; bytes: Uint8Array };
type Term = ReturnType<typeof buildProtestTerm>;

const A4 = { width: 595.28, height: 841.89 };
const MARGIN = 62;
const INK = rgb(0.1, 0.1, 0.12);
const MUTED = rgb(0.42, 0.42, 0.46);

/** The built-in PDF fonts only cover Latin-1; anything else would abort the export. */
function printable(text: string) {
  return text.replace(/[^\x20-\x7E\u00A0-\u00FF–—“”‘’•]/g, "?");
}

function wrap(text: string, font: PDFFont, size: number, width: number) {
  const lines: string[] = [];
  let line = "";
  for (const word of printable(text).split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (line && font.widthOfTextAtSize(next, size) > width) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

function imagePage(pdf: PDFDocument, image: Awaited<ReturnType<PDFDocument["embedPng"]>>) {
  const page = pdf.addPage([A4.width, A4.height]);
  const scale = Math.min((A4.width - 48) / image.width, (A4.height - 48) / image.height, 1);
  const width = image.width * scale, height = image.height * scale;
  page.drawImage(image, { x: (A4.width - width) / 2, y: (A4.height - height) / 2, width, height });
}

/**
 * One PDF per signature: the attached documents in order, then the protest term
 * with the handwritten signature. Attachments that cannot be read are listed in `skipped`.
 */
export async function buildSignaturePdf(input: { attachments: PdfAttachment[]; mark: Uint8Array | null; term: Term; footer: string[] }) {
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const skipped: string[] = [];

  for (const file of input.attachments) {
    try {
      if (file.type === "application/pdf") {
        const source = await PDFDocument.load(file.bytes);
        for (const page of await pdf.copyPages(source, source.getPageIndices())) pdf.addPage(page);
      } else {
        imagePage(pdf, file.type === "image/png" ? await pdf.embedPng(file.bytes) : await pdf.embedJpg(file.bytes));
      }
    } catch {
      skipped.push(file.name);
      const page = pdf.addPage([A4.width, A4.height]);
      wrap(`O documento "${file.name}" não pôde ser incluído neste arquivo. Consulte o original no painel.`, regular, 11, A4.width - MARGIN * 2)
        .forEach((line, index) => page.drawText(line, { x: MARGIN, y: A4.height - MARGIN - index * 16, size: 11, font: regular, color: INK }));
    }
  }

  const page = pdf.addPage([A4.width, A4.height]);
  const width = A4.width - MARGIN * 2;
  let y = A4.height - MARGIN - 10;
  const write = (target: PDFPage, text: string, font: PDFFont, size: number, gapAfter: number, center = false) => {
    for (const line of wrap(text, font, size, width)) {
      const x = center ? (A4.width - font.widthOfTextAtSize(line, size)) / 2 : MARGIN;
      target.drawText(line, { x, y, size, font, color: INK });
      y -= size * 1.5;
    }
    y -= gapAfter;
  };

  const { term } = input;
  write(page, term.title, bold, 13, 22, true);
  for (const paragraph of term.paragraphs) write(page, paragraph, regular, 11, 10);
  y -= 8;
  write(page, term.place, regular, 11, 2);
  write(page, term.date, regular, 11, 20);
  write(page, term.identificationTitle, bold, 11, 4);
  for (const line of term.identification) write(page, line, regular, 11, 2);
  y -= 18;
  write(page, term.signatureTitle, bold, 11, 6);

  const boxHeight = 96;
  if (input.mark) {
    const mark = await pdf.embedPng(input.mark);
    const scale = Math.min(280 / mark.width, boxHeight / mark.height);
    page.drawImage(mark, { x: MARGIN, y: y - boxHeight + (boxHeight - mark.height * scale) / 2, width: mark.width * scale, height: mark.height * scale });
  }
  y -= boxHeight + 4;
  page.drawLine({ start: { x: MARGIN, y }, end: { x: MARGIN + 300, y }, thickness: 0.8, color: INK });

  input.footer.forEach((line, index) =>
    page.drawText(printable(line), { x: MARGIN, y: MARGIN - 14 + (input.footer.length - 1 - index) * 11, size: 8, font: regular, color: MUTED }),
  );

  return { bytes: await pdf.save(), skipped };
}
