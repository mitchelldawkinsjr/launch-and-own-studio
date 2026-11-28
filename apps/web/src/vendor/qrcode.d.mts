declare function qrcode(version: number, correction: 'L' | 'M' | 'Q' | 'H'): {
  addData(data: string, mode?: 'Byte'): void;
  make(): void;
  getModuleCount(): number;
  isDark(row: number, col: number): boolean;
};
export default qrcode;
