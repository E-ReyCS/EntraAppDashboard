/** Save a Blob as a file. Everything is generated in the browser; nothing is uploaded. */
export function downloadBlob(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadText(filename: string, text: string, type: string): void {
  downloadBlob(filename, new Blob([text], { type }));
}

/** e.g. "entra-apps-inventory-2026-12-17.xlsx" */
export function fileStamp(name: string, ext: string, date = new Date()): string {
  return `entra-apps-${name}-${date.toISOString().slice(0, 10)}.${ext}`;
}
