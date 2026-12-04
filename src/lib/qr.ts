import qrcode from "qrcode-generator";

/**
 * A QR code as an SVG string, for a link this app made: the printed Find your
 * match sign.
 *
 * Pure: `qrcode-generator` (MIT, no dependencies) makes the matrix and this
 * draws it as one path, dark on a white square with the four-module quiet zone
 * a phone's camera needs. Always dark on light, whatever the page's theme: a
 * code drawn light on dark is one many cameras will not read.
 *
 * Error correction is M, which reads from a printed page across a hall and
 * keeps the code small for a link of about ninety characters.
 */
export function qrMatrix(text: string): boolean[][] {
  const qr = qrcode(0, "M");
  qr.addData(text, "Byte");
  qr.make();
  const n = qr.getModuleCount();
  return Array.from({ length: n }, (_, row) => Array.from({ length: n }, (_, col) => qr.isDark(row, col)));
}

export function qrSvg(text: string, opts: { title?: string } = {}): string {
  const matrix = qrMatrix(text);
  const quiet = 4;
  const size = matrix.length + quiet * 2;
  let path = "";
  matrix.forEach((row, y) => {
    row.forEach((dark, x) => {
      if (dark) path += `M${x + quiet} ${y + quiet}h1v1h-1z`;
    });
  });
  const title = opts.title ? `<title>${escapeXml(opts.title)}</title>` : "";
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges" role="img">` +
    `${title}<rect width="${size}" height="${size}" fill="#fff"/><path d="${path}" fill="#000"/></svg>`
  );
}

function escapeXml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
