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
