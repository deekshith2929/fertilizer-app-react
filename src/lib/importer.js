import * as XLSX from 'xlsx';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorker;

const clean = value => String(value ?? '').trim();
const headerKey = value => clean(value).toLowerCase().replace(/[^a-z0-9]/g, '');
const aliases = {
  tradeName: ['product', 'productname', 'item', 'itemname', 'tradename', 'brand', 'description', 'materialdescription'],
  technicalName: ['technicalname', 'molecule', 'activeingredient', 'genericname', 'composition', 'formulation', 'formulationtype'],
  productUnit: ['productunit', 'technicalunit', 'formulationunit'],
  packSize: ['packsize', 'size', 'packing', 'pack', 'weight', 'volume'],
  priceExclGst: ['priceexclgst', 'priceexcludinggst', 'price', 'rate', 'dealerprice', 'dealerrate', 'netrate', 'basicrate'],
  priceInclGst: ['priceinclgst', 'priceincludinggst', 'pricewithgst', 'inclusiveprice'],
  packUnit: ['packunit', 'packuom', 'uom', 'unit', 'unitofmeasure', 'measurementunit', 'sizeunit'],
  gst: ['gst', 'gstpercent', 'tax', 'taxpercent'],
  mrp: ['mrp', 'maximumretailprice', 'retailprice'],
  comments: ['comments', 'comment', 'notes', 'remarks']
};
function guessColumn(headers, field) {
  const keys = aliases[field];
  return keys.map(key => headers.find(h => headerKey(h) === key)).find(Boolean) ?? '';
}
function numericValue(value, { percent = false } = {}) {
  let raw = String(value ?? '').replace(/[,₹\s]/g, '');
  if (percent) raw = raw.replace(/%/g, '');
  if (!raw) return '';
  const number = Number(raw);
  return Number.isFinite(number) ? number : '';
}
function rowsToRecords(rows, fileName, sheetName) {
  if (!rows.length) return [];
  const headers = Object.keys(rows[0]);
  const mapping = Object.fromEntries(Object.keys(aliases).map(field => [field, guessColumn(headers, field)]));
  return rows.map((row, index) => ({
    _id: `${fileName}-${sheetName}-${index}`,
    sourceFile: fileName, sourceSheet: sheetName, sourceRow: index + 2,
    tradeName: clean(row[mapping.tradeName]),
    technicalName: mergeTechnicalName(
      clean(row[mapping.technicalName]),
      clean(row[headers.find(header => ['composition', 'formulation', 'formulationtype'].includes(headerKey(header)))]),
    ),
    productUnit: clean(row[mapping.productUnit]).toUpperCase(),
    packSize: clean(row[mapping.packSize]),
    packUnit: clean(row[mapping.packUnit]).toUpperCase(),
    priceExclGst: numericValue(row[mapping.priceExclGst]),
    priceInclGst: numericValue(row[mapping.priceInclGst]),
    gst: numericValue(row[mapping.gst], { percent: true }),
    mrp: numericValue(row[mapping.mrp]),
    comments: clean(row[mapping.comments]),
    mapping, raw: row,
    status: 'needs-review'
  })).filter(r => r.tradeName || r.technicalName || r.priceExclGst !== '' || r.priceInclGst !== '' || r.mrp !== '');
}

function mergeTechnicalName(technicalName, legacyNamePart) {
  if (!technicalName) return legacyNamePart;
  if (!legacyNamePart || technicalName.toLowerCase().includes(legacyNamePart.toLowerCase())) return technicalName;
  return `${technicalName} ${legacyNamePart}`;
}
export async function parseFiles(files) {
  const records = [];
  const errors = [];
  for (const file of files) {
    try {
      if (/\.xlsx?$/i.test(file.name)) {
        const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array' });
        for (const sheetName of workbook.SheetNames) {
          const rows = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { defval: '' });
          records.push(...rowsToRecords(rows, file.name, sheetName));
        }
      } else if (/\.pdf$/i.test(file.name)) {
        const pdf = await pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise;
        let text = '';
        for (let pageNo = 1; pageNo <= pdf.numPages; pageNo++) {
          const page = await pdf.getPage(pageNo);
          const content = await page.getTextContent();
          text += content.items.map(item => item.str).join(' ') + '\n';
        }
        // PDF layouts vary significantly. Preserve extracted text for manual review rather than guessing columns.
        records.push({ _id: `${file.name}-pdf`, sourceFile: file.name, sourceSheet: 'PDF text', sourceRow: 1,
          tradeName: '', technicalName: '', productUnit: '', packSize: '', packUnit: '', priceExclGst: '', priceInclGst: '', gst: '', mrp: '', comments: '', status: 'needs-review',
          pdfText: text.slice(0, 50000), note: 'PDF text extracted; map/structure this document before approval.' });
      } else errors.push(`${file.name}: unsupported file type`);
    } catch (error) { errors.push(`${file.name}: ${error.message}`); }
  }
  return { records, errors };
}

export const IMPORT_TEMPLATE_HEADERS = Object.freeze([
  'Product',
  'Technical Name',
  'Product Unit',
  'Pack Size',
  'Pack Unit',
  'Price Excl GST',
  'Price Incl GST',
  'GST %',
  'MRP',
  'Comments'
]);

export function downloadImportTemplate() {
  const worksheet = XLSX.utils.aoa_to_sheet([IMPORT_TEMPLATE_HEADERS]);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Price List');
  XLSX.writeFile(workbook, 'fertilizer-price-list-template.xlsx');
}
