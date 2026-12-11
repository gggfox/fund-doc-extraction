import { randomUUID } from "node:crypto";

const escape = (s: string) => s.replace(/[\\()]/g, (c) => `\\${c}`);

const content = (lines: readonly string[]) =>
  lines.map((l, i) => `${i === 0 ? "" : "0 -16 Td "}(${escape(l)}) Tj`).join("\n");

export function buildPdf(lines: readonly string[], nonce: string = randomUUID()): Buffer {
  return buildPagesPdf([lines], nonce);
}

export function buildPagesPdf(pages: readonly (readonly string[])[], nonce: string = randomUUID()): Buffer {
  const count = pages.length;
  const kids = pages.map((_, i) => `${4 + i * 2} 0 R`).join(" ");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${kids}] /Count ${count} >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ...pages.flatMap((lines, i) => {
      const stream = `% ${nonce}\nBT /F1 10 Tf 40 760 Td\n${content(lines)}\nET`;
      return [
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`,
        `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`,
      ];
    }),
  ];
  let out = "%PDF-1.4\n";
  const offsets = objects.map((body, i) => {
    const at = Buffer.byteLength(out);
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return at;
  });
  const xref = Buffer.byteLength(out);
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  out += offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("");
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}
