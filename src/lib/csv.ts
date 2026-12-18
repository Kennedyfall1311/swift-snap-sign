/** Splits one CSV line; quoted values may contain the delimiter. */
export function parseCsvLine(line: string, delimiter: ";" | "," = ";") {
  const out: string[] = [];
  let value = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') {
      if (quoted && line[i + 1] === '"') {
        value += '"';
        i++;
      } else quoted = !quoted;
    } else if (c === delimiter && !quoted) {
      out.push(value.trim());
      value = "";
    } else value += c;
  }
  out.push(value.trim());
  return out;
}

/** The file uses ";" when its header has one, so commas inside values (addresses) stay intact. */
export function detectCsvDelimiter(headerLine: string): ";" | "," {
  return headerLine.includes(";") ? ";" : ",";
}
