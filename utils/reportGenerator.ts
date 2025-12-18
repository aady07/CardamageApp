import { PDFDocument, rgb } from 'pdf-lib';
import { Asset } from 'expo-asset';
import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';

export type ReportItem = {
  part: string;
  price: number;
  confidence?: string;
};

export type GenerateReportOptions = {
  claimId?: string | number;
  assessmentId?: string | number;
  vehicleMake?: string;
  vehicleModel?: string;
  total?: number;
  items?: ReportItem[];
  photoModules?: number[]; // require('...') module ids
  generatedAt?: string;
};

const mm = (n: number) => (n * 72) / 25.4;

async function fetchArrayBuffer(uri: string): Promise<ArrayBuffer> {
  const res = await fetch(uri);
  return await res.arrayBuffer();
}

async function loadTemplateBytes(): Promise<Uint8Array> {
  const templateModule = require('../assets/report-template.pdf');
  const asset = Asset.fromModule(templateModule);
  await asset.downloadAsync();
  const arrayBuffer = await fetchArrayBuffer(asset.localUri || asset.uri);
  return new Uint8Array(arrayBuffer);
}

async function loadImageBytesFromModule(moduleId: number): Promise<Uint8Array> {
  const asset = Asset.fromModule(moduleId);
  await asset.downloadAsync();
  const arrayBuffer = await fetchArrayBuffer(asset.localUri || asset.uri);
  return new Uint8Array(arrayBuffer);
}

function setTextIfExists(pdfForm: any, fieldName: string, value: string) {
  try {
    const f = pdfForm.getTextField(fieldName);
    f.setText(value ?? '');
  } catch {
    // ignore missing fields
  }
}

function setCheckboxIfExists(pdfForm: any, fieldName: string, checked: boolean) {
  try {
    const f = pdfForm.getCheckBox(fieldName);
    if (checked) f.check(); else f.uncheck();
  } catch {
    // ignore
  }
}

export async function generateAndShareReport(options: GenerateReportOptions): Promise<string> {
  const templateBytes = await loadTemplateBytes();
  const pdfDoc = await PDFDocument.load(templateBytes);
  const form = pdfDoc.getForm();

  // Fill basic fields
  const now = new Date();
  const generatedAt = options.generatedAt || now.toISOString();
  setTextIfExists(form, 'report.claim.id', String(options.claimId || ''));
  setTextIfExists(form, 'report.vehicle.make', String(options.vehicleMake || ''));
  setTextIfExists(form, 'report.vehicle.model', String(options.vehicleModel || ''));
  setTextIfExists(form, 'report.summary.total', options.total != null ? `INR ${Number(options.total).toLocaleString()}` : '');
  setTextIfExists(form, 'report.generatedAt', generatedAt);

  // Fill line items (up to 8 rows available in template)
  const items = options.items || [];
  const maxRows = 10;
  let partsTotal = 0;
  let laborTotal = 0;
  let grandTotal = 0;
  for (let i = 0; i < Math.min(items.length, maxRows); i += 1) {
    const row = i + 1;
    const item = items[i];
    setTextIfExists(form, `report.items.r${row}.part`, item.part || '');
    setTextIfExists(form, `report.items.r${row}.confidence`, item.confidence || '');
    // Put price into price column and into total aggregation
    const price = Number(item.price || 0);
    setTextIfExists(form, `report.items.r${row}.price`, price ? `INR ${price.toLocaleString()}` : '');
    partsTotal += price;
    grandTotal += price;
  }

  setTextIfExists(form, 'report.items.total', partsTotal ? `INR ${partsTotal.toLocaleString()}` : '');

  // Draw photos on page 4 based on known grid in template
  if (options.photoModules && options.photoModules.length) {
    const pageIndex = 3; // 4th page
    const page = pdfDoc.getPage(pageIndex);
    const photoW = mm(85);
    const photoH = mm(60);
    const gap = mm(10);
    let px = mm(12);
    // Compute y based on template layout
    const height = page.getSize().height;
    // Section header y math mirrored from template: yStart=height-30mm, then -12mm header = height-42mm
    // then py = y4 - 10mm - 60mm
    let py = height - mm(42) - mm(10) - photoH;

    for (let i = 0; i < Math.min(options.photoModules.length, 6); i += 1) {
      const bytes = await loadImageBytesFromModule(options.photoModules[i]);
      let img;
      try {
        img = await pdfDoc.embedJpg(bytes);
      } catch {
        img = await pdfDoc.embedPng(bytes);
      }
      page.drawImage(img, { x: px, y: py, width: photoW, height: photoH });
      px += photoW + gap;
      if ((i + 1) % 2 === 0) {
        px = mm(12);
        py -= photoH + mm(18);
      }
    }
  }

  // Update appearances
  form.updateFieldAppearances();
  const base64 = await pdfDoc.saveAsBase64({ dataUri: false });
  const fileName = `damage-report-${Date.now()}.pdf`;
  const fileUri = FileSystem.cacheDirectory + fileName;
  await FileSystem.writeAsStringAsync(fileUri, base64, { encoding: FileSystem.EncodingType.Base64 });

  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(fileUri, { mimeType: 'application/pdf', dialogTitle: 'Share Damage Report' });
  }

  return fileUri;
}


