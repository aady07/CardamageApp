/* Simplified Damage Report PDF template: Claim & Vehicle, Items (part, confidence, price), Total, Photos */
const fs = require('fs');
const path = require('path');
const { PDFDocument, StandardFonts, rgb } = require('pdf-lib');

function fromProjectRoot(relativePath) {
  const projectRoot = path.resolve(__dirname, '..');
  return path.resolve(projectRoot, relativePath);
}

function tryReadFileSync(filePath) {
  try { return fs.readFileSync(filePath); } catch { return undefined; }
}

async function createTemplate() {
  const pdfDoc = await PDFDocument.create();
  const helvetica = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const helveticaBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const brand = {
    primary: rgb(0.10, 0.24, 0.55),
    primaryLight: rgb(0.90, 0.94, 0.99),
    text: rgb(0.10, 0.10, 0.12),
    line: rgb(0.80, 0.82, 0.86),
    accent: rgb(0.10, 0.68, 0.54),
  };
  const mm = (n) => (n * 72) / 25.4;

  const logoPngPath = fromProjectRoot('assets/images/logo.png');
  const logoBytes = tryReadFileSync(logoPngPath);
  const logoImage = logoBytes ? await pdfDoc.embedPng(logoBytes) : undefined;

  function header(page) {
    const { width, height } = page.getSize();
    const h = mm(22);
    page.drawRectangle({ x: 0, y: height - h, width, height: h, color: brand.primary });
    let x = mm(10);
    const cy = height - h / 2;
    if (logoImage) {
      const lh = mm(14);
      const lw = (logoImage.width / logoImage.height) * lh;
      page.drawImage(logoImage, { x, y: cy - lh / 2, width: lw, height: lh });
      x += lw + mm(8);
    }
    page.drawText('Damage Assessment Report', { x, y: cy + mm(2), size: 16, color: rgb(1,1,1), font: helveticaBold });
    page.drawText('SwiftClaim', { x, y: cy - mm(4), size: 10, color: rgb(1,1,1), font: helvetica });
  }

  function section(page, title, y) {
    const { width } = page.getSize();
    const h = mm(10);
    page.drawRectangle({ x: 0, y: y - h + mm(2), width, height: h, color: brand.primaryLight });
    page.drawText(title, { x: mm(10), y: y - mm(6), size: 11, color: brand.primary, font: helveticaBold });
    return y - h - mm(2);
  }

  function label(page, text, x, y) {
    page.drawText(text, { x, y, size: 9, color: brand.text, font: helveticaBold });
  }

  function textField(page, form, name, x, y, w, h, opts={}) {
    const f = form.createTextField(name);
    if (opts.multiline) f.enableMultiline();
    if (opts.align === 'center') f.setAlignment(1);
    if (opts.align === 'right') f.setAlignment(2);
    f.addToPage(page, { x, y, width: w, height: h, textColor: brand.text, borderColor: brand.line, backgroundColor: rgb(1,1,1) });
    return f;
  }

  const form = pdfDoc.getForm();

  // Page 1: Form-like details and items
  const p1 = pdfDoc.addPage([mm(210), mm(297)]);
  header(p1);
  let y = p1.getSize().height - mm(30);
  const left = mm(12); const right = mm(110);
  const rowH = mm(8); const inputH = mm(7); const w = mm(80);
  // Start directly with Estimate Summary
  y = section(p1, 'Estimate Summary', y);
  label(p1, 'Total', left, y - mm(3));
  textField(p1, form, 'report.summary.total', left, y - rowH, w, inputH, { align: 'right' });

  y -= rowH * 2 + mm(6);
  y = section(p1, 'Damage Items', y);
  // Table header
  const tableLeft = mm(10);
  const colW = [mm(70), mm(30), mm(30)];
  const headers = ['Part', 'Confidence', 'Price'];
  let x = tableLeft;
  const headerY = y - mm(8);
  for (let i = 0; i < headers.length; i++) {
    const cw = colW[i];
    p1.drawRectangle({ x, y: headerY, width: cw, height: mm(8), color: brand.primaryLight });
    p1.drawText(headers[i], { x: x + mm(2), y: headerY + mm(2), size: 9, color: brand.primary, font: helveticaBold });
    x += cw + mm(2);
  }
  let rowTop = headerY - mm(10);
  const maxRows = 10;
  for (let r = 1; r <= maxRows; r++) {
    let cx = tableLeft;
    const h = mm(8);
    textField(p1, form, `report.items.r${r}.part`, cx, rowTop, colW[0], h);
    cx += colW[0] + mm(2);
    textField(p1, form, `report.items.r${r}.confidence`, cx, rowTop, colW[1], h);
    cx += colW[1] + mm(2);
    textField(p1, form, `report.items.r${r}.price`, cx, rowTop, colW[2], h, { align: 'right' });
    rowTop -= h + mm(2);
  }
  // Items total
  p1.drawText('Items Total', { x: tableLeft, y: rowTop - mm(6), size: 10, color: brand.text, font: helveticaBold });
  textField(p1, form, 'report.items.total', tableLeft + colW[0] + colW[1] + mm(4), rowTop - mm(8), colW[2], mm(8), { align: 'right' });

  // Footer with generated at
  const footerY = mm(12);
  p1.drawLine({ start: { x: mm(10), y: footerY + mm(8) }, end: { x: p1.getSize().width - mm(10), y: footerY + mm(8) }, thickness: 0.5, color: brand.line });
  p1.drawText('Generated At', { x: mm(10), y: footerY + mm(2), size: 8, color: brand.text, font: helveticaBold });
  textField(p1, form, 'report.generatedAt', mm(30), footerY - mm(2), mm(60), mm(6));

  // Page 2: Photos grid
  const p2 = pdfDoc.addPage([mm(210), mm(297)]);
  header(p2);
  let y2 = p2.getSize().height - mm(30);
  y2 = section(p2, 'Photos', y2);
  const photoW = mm(85), photoH = mm(60), gap = mm(10);
  let px = mm(12);
  let py = y2 - mm(10) - photoH;
  for (let i = 1; i <= 6; i++) {
    p2.drawRectangle({ x: px, y: py, width: photoW, height: photoH, borderColor: brand.line, borderWidth: 1, color: rgb(1,1,1) });
    p2.drawText(`Photo ${i}`, { x: px + mm(2), y: py + photoH + mm(2), size: 9, color: brand.text, font: helveticaBold });
    textField(p2, form, `report.photos.p${i}.caption`, px, py - mm(8), photoW, mm(6));
    px += photoW + gap;
    if (i % 2 === 0) { px = mm(12); py -= photoH + mm(18); }
  }

  form.updateFieldAppearances(helvetica);
  const pdfBytes = await pdfDoc.save();

  const outMobile = fromProjectRoot('assets/report-template.pdf');
  const outWeb = path.resolve(fromProjectRoot('.'), '../CarDamageAnalyzerWeb/src/assets/report-template.pdf');
  fs.writeFileSync(outMobile, pdfBytes);
  try { fs.mkdirSync(path.dirname(outWeb), { recursive: true }); fs.writeFileSync(outWeb, pdfBytes); } catch {}
}

createTemplate().catch((e) => { process.exit(1); });


