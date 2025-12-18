/*
  Generates a styled multi-page Damage Assessment Report PDF template with AcroForm fields.
  The template is written to:
    - CarDamageAnalyzer/assets/report-template.pdf
    - CarDamageAnalyzerWeb/src/assets/report-template.pdf (if the web project exists)

  Usage:
    npm run scripts.generate:report-template
*/

const fs = require('fs');
const path = require('path');
const { PDFDocument, StandardFonts, rgb } = require('pdf-lib');

/**
 * Resolve a path from the CarDamageAnalyzer project root
 */
function fromProjectRoot(relativePath) {
  const projectRoot = path.resolve(__dirname, '..');
  return path.resolve(projectRoot, relativePath);
}

/**
 * Attempt to read a file; return undefined if not found
 */
function tryReadFileSync(filePath) {
  try {
    return fs.readFileSync(filePath);
  } catch {
    return undefined;
  }
}

async function createTemplate() {
  const pdfDoc = await PDFDocument.create();

  // Brand palette
  const brandPrimary = rgb(0.07, 0.39, 0.71); // deep blue
  const brandPrimaryLight = rgb(0.86, 0.93, 0.98);
  const brandAccent = rgb(0.98, 0.58, 0.11); // orange
  const textDark = rgb(0.12, 0.12, 0.12);
  const lineGray = rgb(0.78, 0.78, 0.80);

  // Fonts
  const helvetica = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const helveticaBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  // Logo
  const logoPngPath = fromProjectRoot('assets/images/logo.png');
  const logoBytes = tryReadFileSync(logoPngPath);
  const logoImage = logoBytes ? await pdfDoc.embedPng(logoBytes) : undefined;

  // Helpers
  const mm = (n) => (n * 72) / 25.4; // millimeters to points

  function drawHeader(page, title, subtitle) {
    const { width, height } = page.getSize();
    const headerHeight = mm(22);
    // Header background band
    page.drawRectangle({ x: 0, y: height - headerHeight, width, height: headerHeight, color: brandPrimary });

    // Logo left
    let cursorX = mm(10);
    const centerY = height - headerHeight / 2;
    if (logoImage) {
      const logoHeight = mm(14);
      const logoWidth = (logoImage.width / logoImage.height) * logoHeight;
      page.drawImage(logoImage, { x: cursorX, y: centerY - logoHeight / 2, width: logoWidth, height: logoHeight });
      cursorX += logoWidth + mm(8);
    }

    // Title and subtitle
    page.drawText(title, {
      x: cursorX,
      y: centerY + mm(2),
      size: 16,
      color: rgb(1, 1, 1),
      font: helveticaBold,
    });
    page.drawText(subtitle, {
      x: cursorX,
      y: centerY - mm(4),
      size: 10,
      color: rgb(1, 1, 1),
      font: helvetica,
    });
  }

  function drawSectionHeader(page, text, y) {
    const { width } = page.getSize();
    const height = mm(10);
    page.drawRectangle({ x: 0, y: y - height + mm(2), width, height, color: brandPrimaryLight });
    page.drawText(text, { x: mm(10), y: y - mm(6), size: 11, color: brandPrimary, font: helveticaBold });
    return y - height - mm(2);
  }

  function drawLabel(page, text, x, y, size = 9, color = textDark) {
    page.drawText(text, { x, y, size, color, font: helveticaBold });
  }

  function addTextField(page, form, name, x, y, w, h, opts = {}) {
    const field = form.createTextField(name);
    field.setText('');
    field.enableReadOnly(false);
    if (opts.multiline) field.enableMultiline();
    if (opts.align === 'center') field.setAlignment(1);
    if (opts.align === 'right') field.setAlignment(2);
    field.addToPage(page, { x, y, width: w, height: h, textColor: textDark, borderColor: lineGray, backgroundColor: rgb(1, 1, 1) });
    return field;
  }

  function addCheckbox(page, form, name, x, y, size) {
    const cb = form.createCheckBox(name);
    cb.addToPage(page, { x, y, width: size, height: size, borderColor: lineGray, backgroundColor: rgb(1, 1, 1) });
    return cb;
  }

  function drawDivider(page, y) {
    const { width } = page.getSize();
    page.drawLine({ start: { x: mm(10), y }, end: { x: width - mm(10), y }, thickness: 0.5, color: lineGray });
  }

  const form = pdfDoc.getForm();

  // PAGE 1 — Summary
  const page1 = pdfDoc.addPage([mm(210), mm(297)]); // A4
  drawHeader(page1, 'Damage Assessment Report', 'SwiftClaim — Vehicle Damage & Cost Estimate');

  let y = page1.getSize().height - mm(30);
  y = drawSectionHeader(page1, 'Claim & Policyholder', y);
  const leftX = mm(12);
  const rightX = mm(110);
  const rowH = mm(8);
  const inputH = mm(7);
  const labelGap = mm(3);
  const inputW = mm(80);

  // Claim info (left)
  drawLabel(page1, 'Claim ID', leftX, y - labelGap);
  addTextField(page1, form, 'report.claim.claimId', leftX, y - rowH, inputW, inputH);
  drawLabel(page1, 'Assessment ID', leftX, y - labelGap - rowH * 1);
  addTextField(page1, form, 'report.claim.assessmentId', leftX, y - rowH * 2, inputW, inputH);
  drawLabel(page1, 'Created At', leftX, y - labelGap - rowH * 2);
  addTextField(page1, form, 'report.claim.createdAt', leftX, y - rowH * 3, inputW, inputH);

  // Policyholder (right)
  drawLabel(page1, 'Full Name', rightX, y - labelGap);
  addTextField(page1, form, 'report.policyholder.fullName', rightX, y - rowH, inputW, inputH);
  drawLabel(page1, 'Phone', rightX, y - labelGap - rowH * 1);
  addTextField(page1, form, 'report.policyholder.phone', rightX, y - rowH * 2, inputW, inputH);
  drawLabel(page1, 'Email', rightX, y - labelGap - rowH * 2);
  addTextField(page1, form, 'report.policyholder.email', rightX, y - rowH * 3, inputW, inputH);

  y -= rowH * 4 + mm(6);
  drawLabel(page1, 'Address', leftX, y - labelGap);
  addTextField(page1, form, 'report.policyholder.address', leftX, y - mm(22), page1.getSize().width - mm(24), mm(18), { multiline: true });

  y -= mm(30);
  y = drawSectionHeader(page1, 'Vehicle & Assessor', y);

  // Vehicle (left)
  drawLabel(page1, 'Make', leftX, y - labelGap);
  addTextField(page1, form, 'report.vehicle.make', leftX, y - rowH, inputW, inputH);
  drawLabel(page1, 'Model', leftX, y - labelGap - rowH * 1);
  addTextField(page1, form, 'report.vehicle.model', leftX, y - rowH * 2, inputW, inputH);
  drawLabel(page1, 'Year', leftX, y - labelGap - rowH * 2);
  addTextField(page1, form, 'report.vehicle.year', leftX, y - rowH * 3, inputW, inputH);
  drawLabel(page1, 'VIN', leftX, y - labelGap - rowH * 3);
  addTextField(page1, form, 'report.vehicle.vin', leftX, y - rowH * 4, inputW, inputH);
  drawLabel(page1, 'License Plate', leftX, y - labelGap - rowH * 4);
  addTextField(page1, form, 'report.vehicle.licensePlate', leftX, y - rowH * 5, inputW, inputH);

  // Assessor (right)
  drawLabel(page1, 'Assessor Name', rightX, y - labelGap);
  addTextField(page1, form, 'report.assessor.name', rightX, y - rowH, inputW, inputH);
  drawLabel(page1, 'Assessor ID', rightX, y - labelGap - rowH * 1);
  addTextField(page1, form, 'report.assessor.id', rightX, y - rowH * 2, inputW, inputH);
  drawLabel(page1, 'Contact', rightX, y - labelGap - rowH * 2);
  addTextField(page1, form, 'report.assessor.contact', rightX, y - rowH * 3, inputW, inputH);

  // PAGE 2 — Incident & Summary
  const page2 = pdfDoc.addPage([mm(210), mm(297)]);
  drawHeader(page2, 'Damage Assessment Report', 'Incident Details & Summary');
  let y2 = page2.getSize().height - mm(30);
  y2 = drawSectionHeader(page2, 'Incident Details', y2);
  drawLabel(page2, 'Date', leftX, y2 - labelGap);
  addTextField(page2, form, 'report.incident.date', leftX, y2 - rowH, inputW, inputH);
  drawLabel(page2, 'Time', leftX, y2 - labelGap - rowH * 1);
  addTextField(page2, form, 'report.incident.time', leftX, y2 - rowH * 2, inputW, inputH);
  drawLabel(page2, 'Location', leftX, y2 - labelGap - rowH * 2);
  addTextField(page2, form, 'report.incident.location', leftX, y2 - rowH * 3, page2.getSize().width - mm(24), inputH);

  drawLabel(page2, 'Description', leftX, y2 - labelGap - rowH * 3);
  addTextField(page2, form, 'report.incident.description', leftX, y2 - mm(30), page2.getSize().width - mm(24), mm(22), { multiline: true });

  y2 -= mm(38);
  y2 = drawSectionHeader(page2, 'Fault & Severity', y2);

  // Fault checkboxes
  drawLabel(page2, 'Fault:', leftX, y2 - labelGap);
  addCheckbox(page2, form, 'report.incident.fault.partyInsured', leftX + mm(18), y2 - rowH + mm(1.5), mm(4));
  page2.drawText('Insured', { x: leftX + mm(24), y: y2 - rowH + mm(1), size: 9, color: textDark, font: helvetica });
  addCheckbox(page2, form, 'report.incident.fault.otherParty', leftX + mm(45), y2 - rowH + mm(1.5), mm(4));
  page2.drawText('Other Party', { x: leftX + mm(51), y: y2 - rowH + mm(1), size: 9, color: textDark, font: helvetica });

  drawLabel(page2, 'Police Report #', rightX, y2 - labelGap);
  addTextField(page2, form, 'report.incident.policeReportNumber', rightX, y2 - rowH, inputW, inputH);

  // Severity
  drawLabel(page2, 'Severity:', leftX, y2 - rowH * 1 - labelGap);
  addCheckbox(page2, form, 'report.summary.severity.minor', leftX + mm(18), y2 - rowH * 2 + mm(1.5), mm(4));
  page2.drawText('Minor', { x: leftX + mm(24), y: y2 - rowH * 2 + mm(1), size: 9, color: textDark, font: helvetica });
  addCheckbox(page2, form, 'report.summary.severity.moderate', leftX + mm(45), y2 - rowH * 2 + mm(1.5), mm(4));
  page2.drawText('Moderate', { x: leftX + mm(51), y: y2 - rowH * 2 + mm(1), size: 9, color: textDark, font: helvetica });
  addCheckbox(page2, form, 'report.summary.severity.severe', leftX + mm(78), y2 - rowH * 2 + mm(1.5), mm(4));
  page2.drawText('Severe', { x: leftX + mm(84), y: y2 - rowH * 2 + mm(1), size: 9, color: textDark, font: helvetica });

  y2 -= rowH * 3 + mm(6);
  y2 = drawSectionHeader(page2, 'Cost Summary', y2);
  drawLabel(page2, 'Estimated Parts Cost', leftX, y2 - labelGap);
  addTextField(page2, form, 'report.summary.estimatedPartsCost', leftX, y2 - rowH, inputW, inputH, { align: 'right' });
  drawLabel(page2, 'Estimated Labor Cost', rightX, y2 - labelGap);
  addTextField(page2, form, 'report.summary.estimatedLaborCost', rightX, y2 - rowH, inputW, inputH, { align: 'right' });
  drawLabel(page2, 'Estimated Total Cost', leftX, y2 - labelGap - rowH * 1);
  addTextField(page2, form, 'report.summary.estimatedTotalCost', leftX, y2 - rowH * 2, inputW, inputH, { align: 'right' });
  drawLabel(page2, 'Notes', rightX, y2 - labelGap - rowH * 1);
  addTextField(page2, form, 'report.summary.notes', rightX, y2 - mm(22), inputW, mm(18), { multiline: true });

  // PAGE 3 — Line Items Table
  const page3 = pdfDoc.addPage([mm(210), mm(297)]);
  drawHeader(page3, 'Damage Assessment Report', 'Repair Items & Totals');
  let y3 = page3.getSize().height - mm(30);
  y3 = drawSectionHeader(page3, 'Repair/Replace Line Items', y3);

  const tblLeft = mm(10);
  const tblRight = page3.getSize().width - mm(10);
  const colWidths = [mm(26), mm(22), mm(22), mm(22), mm(14), mm(22), mm(22), mm(22)];
  const headers = ['Part', 'Area', 'Damage', 'Method', 'Hours', 'Labor', 'Parts', 'Line Total'];
  const headerY = y3 - mm(8);
  let xCursor = tblLeft;
  headers.forEach((h, idx) => {
    const w = colWidths[idx];
    page3.drawRectangle({ x: xCursor, y: headerY, width: w, height: mm(8), color: brandPrimaryLight });
    page3.drawText(h, { x: xCursor + mm(2), y: headerY + mm(2), size: 9, color: brandPrimary, font: helveticaBold });
    xCursor += w + mm(1);
  });

  let rowTop = headerY - mm(10);
  const maxRows = 8;
  for (let r = 1; r <= maxRows; r += 1) {
    let colX = tblLeft;
    const cellH = mm(8);
    const fieldY = rowTop;
    addTextField(page3, form, `report.items.r${r}.part`, colX, fieldY, colWidths[0], cellH);
    colX += colWidths[0] + mm(1);
    addTextField(page3, form, `report.items.r${r}.area`, colX, fieldY, colWidths[1], cellH);
    colX += colWidths[1] + mm(1);
    addTextField(page3, form, `report.items.r${r}.damageType`, colX, fieldY, colWidths[2], cellH);
    colX += colWidths[2] + mm(1);
    addTextField(page3, form, `report.items.r${r}.repairMethod`, colX, fieldY, colWidths[3], cellH);
    colX += colWidths[3] + mm(1);
    addTextField(page3, form, `report.items.r${r}.laborHours`, colX, fieldY, colWidths[4], cellH, { align: 'right' });
    colX += colWidths[4] + mm(1);
    addTextField(page3, form, `report.items.r${r}.laborCost`, colX, fieldY, colWidths[5], cellH, { align: 'right' });
    colX += colWidths[5] + mm(1);
    addTextField(page3, form, `report.items.r${r}.partsCost`, colX, fieldY, colWidths[6], cellH, { align: 'right' });
    colX += colWidths[6] + mm(1);
    addTextField(page3, form, `report.items.r${r}.lineTotal`, colX, fieldY, colWidths[7], cellH, { align: 'right' });
    rowTop -= cellH + mm(2);
  }

  // Totals row
  drawDivider(page3, rowTop + mm(1));
  page3.drawText('Totals', { x: tblLeft, y: rowTop - mm(6), size: 10, color: textDark, font: helveticaBold });
  addTextField(page3, form, 'report.items.totals.laborCost', tblRight - (colWidths[7] + colWidths[6] + colWidths[5] + mm(3)), rowTop - mm(8), colWidths[5], mm(8), { align: 'right' });
  addTextField(page3, form, 'report.items.totals.partsCost', tblRight - (colWidths[7] + colWidths[6] + mm(2)), rowTop - mm(8), colWidths[6], mm(8), { align: 'right' });
  addTextField(page3, form, 'report.items.totals.grandTotal', tblRight - (colWidths[7] + mm(1)), rowTop - mm(8), colWidths[7], mm(8), { align: 'right' });

  // PAGE 4 — Photos & Signatures
  const page4 = pdfDoc.addPage([mm(210), mm(297)]);
  drawHeader(page4, 'Damage Assessment Report', 'Photos, Approvals & Signatures');
  let y4 = page4.getSize().height - mm(30);
  y4 = drawSectionHeader(page4, 'Photos', y4);

  // Photo grid (2 columns x 3 rows)
  const photoW = mm(85);
  const photoH = mm(60);
  const gap = mm(10);
  let px = mm(12);
  let py = y4 - mm(10) - photoH;
  for (let i = 1; i <= 6; i += 1) {
    page4.drawRectangle({ x: px, y: py, width: photoW, height: photoH, borderColor: lineGray, borderWidth: 1, color: rgb(1, 1, 1) });
    page4.drawText(`Photo ${i}`, { x: px + mm(2), y: py + photoH + mm(2), size: 9, color: textDark, font: helveticaBold });
    addTextField(page4, form, `report.photos.p${i}.caption`, px, py - mm(8), photoW, mm(6));
    px += photoW + gap;
    if (i % 2 === 0) {
      px = mm(12);
      py -= photoH + mm(18);
    }
  }

  y4 = py - mm(10);
  y4 = drawSectionHeader(page4, 'Approvals & Signatures', y4);

  drawLabel(page4, 'Assessor Name', leftX, y4 - labelGap);
  addTextField(page4, form, 'report.signatures.assessor.name', leftX, y4 - rowH, inputW, inputH);
  drawLabel(page4, 'Date', leftX + inputW + mm(6), y4 - labelGap);
  addTextField(page4, form, 'report.signatures.assessor.date', leftX + inputW + mm(6), y4 - rowH, mm(30), inputH);

  drawLabel(page4, 'Customer Name', rightX, y4 - labelGap);
  addTextField(page4, form, 'report.signatures.customer.name', rightX, y4 - rowH, inputW, inputH);
  drawLabel(page4, 'Date', rightX + inputW + mm(6), y4 - labelGap);
  addTextField(page4, form, 'report.signatures.customer.date', rightX + inputW + mm(6), y4 - rowH, mm(30), inputH);

  page4.drawText('Approvals:', { x: leftX, y: y4 - rowH * 2 - mm(2), size: 10, color: textDark, font: helveticaBold });
  addCheckbox(page4, form, 'report.approval.customerApproved', leftX + mm(20), y4 - rowH * 2 - mm(1), mm(5));
  page4.drawText('Customer Approved', { x: leftX + mm(27), y: y4 - rowH * 2 - mm(0.5), size: 9, color: textDark, font: helvetica });
  addCheckbox(page4, form, 'report.approval.insurerApproved', leftX + mm(70), y4 - rowH * 2 - mm(1), mm(5));
  page4.drawText('Insurer Approved', { x: leftX + mm(77), y: y4 - rowH * 2 - mm(0.5), size: 9, color: textDark, font: helvetica });

  // Footer
  const footerY = mm(12);
  page4.drawLine({ start: { x: mm(10), y: footerY + mm(8) }, end: { x: page4.getSize().width - mm(10), y: footerY + mm(8) }, thickness: 0.5, color: lineGray });
  page4.drawText('Disclaimer: This report provides an estimate based on available information and images. Final costs may vary after detailed inspection.', { x: mm(10), y: footerY + mm(4), size: 8, color: textDark, font: helvetica });
  drawLabel(page4, 'Generated At', page4.getSize().width - mm(60), footerY + mm(4));
  addTextField(page4, form, 'report.footer.generatedAt', page4.getSize().width - mm(60), footerY - mm(2), mm(50), mm(6));

  // Update appearances to ensure fields render correctly
  form.updateFieldAppearances(helvetica);

  const pdfBytes = await pdfDoc.save();

  // Output locations
  const outMobile = fromProjectRoot('assets/report-template.pdf');
  const outWeb = path.resolve(fromProjectRoot('.'), '../CarDamageAnalyzerWeb/src/assets/report-template.pdf');

  fs.writeFileSync(outMobile, pdfBytes);
  try {
    fs.mkdirSync(path.dirname(outWeb), { recursive: true });
    fs.writeFileSync(outWeb, pdfBytes);
  } catch {
    // web path may not exist; ignore
  }

  // eslint-disable-next-line no-console
}

createTemplate().catch((err) => {
  process.exit(1);
});


