import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Printer } from '@bcyesil/capacitor-plugin-printer';

export type ExportColumn = { label: string; value: (row: any) => unknown };

const cell = (value: unknown) => {
  const raw = value == null ? '' : value instanceof Date ? value.toISOString() : String(value);
  return '"' + raw.replace(/"/g, '""') + '"';
};

const escapeHtml = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[char] || char));

const blobToBase64 = async (blob: Blob) => {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary);
};

export function downloadBlobFile(blob: Blob, filename: string) {
  if (Capacitor.isNativePlatform()) {
    void (async () => {
      try {
        const permission = await Filesystem.requestPermissions();
        if (permission.publicStorage !== 'granted') {
          throw new Error('Storage permission was not granted. Please allow file access and try again.');
        }
        const data = await blobToBase64(blob);
        await Filesystem.writeFile({
          path: filename,
          data,
          directory: Directory.Documents,
          recursive: true,
        });
        window.alert('File saved successfully in the Documents folder on your phone.');
      } catch (error) {
        const message = error instanceof Error ? error.message : 'The file could not be saved on this device.';
        window.alert(message);
      }
    })();
    return;
  }

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Some mobile browsers need the object URL to remain valid after the click.
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function exportRowsCsv(_title: string, filename: string, rows: any[], columns: ExportColumn[]) {
  if (!rows.length) throw new Error('There are no records to export.');
  const csv = '\\uFEFF' + [columns.map(column => cell(column.label)).join(','), ...rows.map(row => columns.map(column => cell(column.value(row))).join(','))].join('\\r\\n');
  downloadBlobFile(new Blob([csv], { type: 'text/csv;charset=utf-8;' }), filename + '-' + new Date().toISOString().slice(0, 10) + '.csv');
}

const buildPrintHtml = (title: string, rows: any[], columns: ExportColumn[], details: string) => {
  const heading = columns.map(column => '<th>' + escapeHtml(column.label) + '</th>').join('');
  const body = rows.map(row => '<tr>' + columns.map(column => '<td>' + escapeHtml(column.value(row)) + '</td>').join('') + '</tr>').join('');
  return '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + escapeHtml(title) + '</title><style>body{font:11px Arial,sans-serif;color:#111;padding:18px}h1{font-size:18px;margin-bottom:4px}p{font-size:11px}table{width:100%;border-collapse:collapse}th,td{border:1px solid #bbb;padding:5px;text-align:left;overflow-wrap:anywhere}th{background:#eee}thead{display:table-header-group}tr{break-inside:avoid}@page{size:landscape;margin:10mm}@media print{body{padding:0}}</style></head><body><h1>HIDAYATUL ADFAL GROUP OF SCHOOL</h1><h2>' + escapeHtml(title) + '</h2><p>' + escapeHtml(details) + ' · Records: ' + rows.length + ' · Generated: ' + escapeHtml(new Date().toLocaleString()) + '</p><table><thead><tr>' + heading + '</tr></thead><tbody>' + body + '</tbody></table></body></html>';
};


/**
 * Print a report-sheet element using the native Android print plugin when the
 * app is running inside Capacitor. Browser users continue to use the browser
 * print dialog. Computed styles are copied inline so the native print WebView
 * receives the same report design without depending on the app's CSS bundle.
 */
export function printReportElement(elementId: string, title: string) {
  const source = document.getElementById(elementId);
  if (!source) {
    window.alert('The report sheet could not be found. Please reopen the report and try again.');
    return;
  }

  if (!Capacitor.isNativePlatform()) {
    window.print();
    return;
  }

  // Keep the report's original CSS instead of freezing computed screen styles.
  // Copying computed styles locks every child (especially the table wrapper and
  // table columns) to the phone viewport width, even when the outer sheet is A4.
  const clone = source.cloneNode(true) as HTMLElement;

  const sourceImages = Array.from(source.querySelectorAll<HTMLImageElement>('img'));
  const cloneImages = Array.from(clone.querySelectorAll<HTMLImageElement>('img'));
  sourceImages.forEach((image, index) => {
    if (cloneImages[index]) cloneImages[index].src = image.currentSrc || image.src;
  });

  clone.style.setProperty('width', '190mm', 'important');
  clone.style.setProperty('max-width', 'none', 'important');
  clone.style.setProperty('min-width', '0', 'important');
  clone.style.setProperty('flex', 'none', 'important');
  clone.style.setProperty('height', 'auto', 'important');
  clone.style.setProperty('min-height', '277mm', 'important');
  clone.style.setProperty('margin', '0 auto', 'important');
  clone.style.setProperty('box-sizing', 'border-box', 'important');

  // Load the app's real stylesheets in the standalone native print WebView.
  // A base URL also makes relative images/fonts resolve correctly.
  const stylesheetLinks = Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"][href]'))
    .map(link => '<link rel="stylesheet" href="' + escapeHtml(link.href) + '">')
    .join('');
  const inlineStyles = Array.from(document.querySelectorAll<HTMLStyleElement>('style'))
    .map(style => '<style>' + (style.textContent || '') + '</style>')
    .join('');

  const html = '<!doctype html><html><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<base href="' + escapeHtml(document.baseURI) + '">' +
    '<title>' + escapeHtml(title) + '</title>' +
    stylesheetLinks + inlineStyles +
    '<style>' +
    '@page{size:A4 portrait;margin:5mm}' +
    'html,body{width:100%!important;margin:0!important;padding:0!important;background:#fff!important}' +
    'body{font-family:Arial,sans-serif;color:#111;-webkit-print-color-adjust:exact;print-color-adjust:exact}' +
    '#print-report,.report-sheet{display:block!important;position:static!important;float:none!important;width:190mm!important;max-width:none!important;min-width:0!important;height:auto!important;min-height:277mm!important;margin:0 auto!important;padding:14px!important;box-sizing:border-box!important;overflow:visible!important;break-inside:avoid!important;page-break-inside:avoid!important}' +
    '#print-report *,.report-sheet *{box-sizing:border-box}' +
    '#print-report .table-wrap,.report-sheet .table-wrap{display:block!important;width:100%!important;max-width:none!important;min-width:0!important;overflow:visible!important}' +
    '#print-report table,.report-sheet table{display:table!important;width:100%!important;max-width:none!important;min-width:0!important;table-layout:fixed!important;border-collapse:collapse!important;white-space:normal!important}' +
    '#print-report th,#print-report td,.report-sheet th,.report-sheet td{overflow-wrap:anywhere!important;word-break:normal!important}' +
    '#print-report img,.report-sheet img{max-width:100%;object-fit:contain}' +
    '</style></head><body>' + clone.outerHTML + '</body></html>';

  void Printer.print({
    content: html,
    name: title.replace(/[^a-z0-9-_ ]/gi, '').trim() || 'Student Academic Report',
    orientation: 'portrait',
  }).catch(error => {
    const message = error instanceof Error ? error.message : 'The report print preview could not be opened. Please try again.';
    window.alert(message);
  });
}

export function printRowsPdf(title: string, rows: any[], columns: ExportColumn[], details = '') {
  if (!rows.length) throw new Error('There are no records to print.');
  const html = buildPrintHtml(title, rows, columns, details);

  if (Capacitor.isNativePlatform()) {
    void Printer.print({
      content: html,
      name: title.replace(/[^a-z0-9-_ ]/gi, '').trim() || 'School Report',
      orientation: 'landscape',
    }).catch(error => {
      const message = error instanceof Error ? error.message : 'The print preview could not be opened. Please try again.';
      window.alert(message);
    });
    return;
  }

  const frame = document.createElement('iframe');
  frame.setAttribute('title', title + ' print preview');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.position = 'fixed';
  frame.style.width = '1px';
  frame.style.height = '1px';
  frame.style.left = '-10000px';
  frame.style.bottom = '0';
  frame.style.border = '0';
  frame.onload = () => {
    const printWindow = frame.contentWindow;
    if (!printWindow) {
      frame.remove();
      throw new Error('The print preview could not be opened. Please try again.');
    }
    printWindow.onafterprint = () => window.setTimeout(() => frame.remove(), 500);
    printWindow.focus();
    window.setTimeout(() => {
      try {
        printWindow.print();
      } catch (error) {
        frame.remove();
        throw error;
      }
    }, 300);
  };
  frame.srcdoc = html;
  document.body.appendChild(frame);
}
