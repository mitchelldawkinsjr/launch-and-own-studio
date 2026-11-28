import qrcode from './vendor/qrcode.mjs';

/** Only http(s), no embedded credentials; URL serializes non-ASCII safely before byte encoding. */
export function qrMatrix(input: string): boolean[][] | null {
  try {
    const url = new URL(input);
    if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username || url.password) return null;
    const value = url.href;
    if (value.length > 512 || /[^\x20-\x7e]/.test(value)) return null;
    const qr = qrcode(0, 'M');
    qr.addData(value, 'Byte');
    qr.make();
    const count = qr.getModuleCount();
    return Array.from({length: count}, (_, y) => Array.from({length: count}, (_, x) => qr.isDark(y, x)));
  } catch { return null; }
}
