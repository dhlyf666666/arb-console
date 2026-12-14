/**
 * 100% 本地纯 TypeScript ISO/IEC 18004 QR Code (ECC Level L, Versions 1..10) 矩阵与 SVG 生成器。
 * 强制采用 ISO/IEC 18004 标准 4 模块白色静区（`QR_QUIET_ZONE_MODULES = 4`，背景 `#ffffff`），
 * 彻底杜绝深色主题下扫码识别失败，且零第三方外部网络请求，防止泄露 TOTP 种子密钥。
 */

type QrVersionSpec = readonly [
  version: number,
  totalDataCodewords: number,
  eccCodewordsPerBlock: number,
  numBlocks: number,
  alignmentCenters: readonly number[],
];

export const QR_QUIET_ZONE_MODULES = 4;

const QR_L_SPECS: readonly QrVersionSpec[] = [
  [1, 19, 7, 1, []],
  [2, 34, 10, 1, [6, 18]],
  [3, 55, 15, 1, [6, 22]],
  [4, 80, 20, 1, [6, 26]],
  [5, 108, 26, 1, [6, 30]],
  [6, 136, 18, 2, [6, 34]],
  [7, 156, 20, 2, [6, 22, 38]],
  [8, 194, 24, 2, [6, 24, 42]],
  [9, 232, 30, 2, [6, 26, 46]],
  [10, 274, 18, 4, [6, 28, 50]],
] as const;

export interface LocalQrSvgData {
  moduleCount: number;
  quietZoneModules: number;
  viewSize: number;
  pathD: string;
}

/**
 * 在浏览器本地编码 `otpauth://` URI 并计算带 4 模块静区的二维码 SVG `<path>` 坐标，零网络外发。
 */
export function computeLocalQrSvgData(text: string): LocalQrSvgData {
  const payload = new TextEncoder().encode(String(text || ''));
  const spec = QR_L_SPECS.find(
    ([ver, dataCw]) => 4 + (ver < 10 ? 8 : 16) + payload.length * 8 <= dataCw * 8
  );
  if (!spec) {
    throw new Error('QR payload exceeds Version 10 capacity');
  }
  const [ver, totalDataCw, eccCw, numBlocks, alignCenters] = spec;
  const ccBits = ver < 10 ? 8 : 16;

  const bits: number[] = [];
  const pushBits = (val: number, len: number): void => {
    for (let i = len - 1; i >= 0; i--) {
      bits.push((val >>> i) & 1);
    }
  };
  pushBits(0b0100, 4);
  pushBits(payload.length, ccBits);
  for (const b of payload) {
    pushBits(b, 8);
  }
  const maxDataBits = totalDataCw * 8;
  pushBits(0, Math.min(4, maxDataBits - bits.length));
  while (bits.length % 8 !== 0) {
    bits.push(0);
  }

  const dataBytes: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0;
    for (let j = 0; j < 8; j++) {
      byte = (byte << 1) | bits[i + j];
    }
    dataBytes.push(byte);
  }
  let padToggle = 0;
  while (dataBytes.length < totalDataCw) {
    dataBytes.push(padToggle % 2 === 0 ? 0xec : 0x11);
    padToggle++;
  }

  const finalCodewords = computeReedSolomonCodewords(dataBytes, totalDataCw, eccCw, numBlocks);
  return buildQrMatrixPath(ver, alignCenters, finalCodewords);
}

/**
 * 计算 QR 码 Reed-Solomon 纠错码字并按块交织输出完整码字序列。
 */
function computeReedSolomonCodewords(
  dataBytes: number[],
  totalDataCw: number,
  eccCw: number,
  numBlocks: number
): number[] {
  const gfExp = new Uint8Array(512);
  const gfLog = new Uint8Array(256);
  let x = 1;
  for (let i = 0; i < 255; i++) {
    gfExp[i] = x;
    gfLog[x] = i;
    x = (x << 1) ^ (x & 0x80 ? 0x11d : 0);
  }
  for (let i = 255; i < 512; i++) {
    gfExp[i] = gfExp[i - 255];
  }
  const gfMul = (a: number, b: number): number =>
    a === 0 || b === 0 ? 0 : gfExp[gfLog[a] + gfLog[b]];

  let gen = [1];
  for (let i = 0; i < eccCw; i++) {
    const next = new Array<number>(gen.length + 1).fill(0);
    for (let j = 0; j < gen.length; j++) {
      next[j] ^= gen[j];
      next[j + 1] ^= gfMul(gen[j], gfExp[i]);
    }
    gen = next;
  }

  const shortBlocks = numBlocks - (totalDataCw % numBlocks);
  const shortLen = Math.floor(totalDataCw / numBlocks);
  const dataBlocks: number[][] = [];
  const eccBlocks: number[][] = [];
  let offset = 0;
  for (let b = 0; b < numBlocks; b++) {
    const bLen = shortLen + (b < shortBlocks ? 0 : 1);
    const block = dataBytes.slice(offset, offset + bLen);
    offset += bLen;
    dataBlocks.push(block);
    const rem = new Uint8Array(eccCw);
    for (const d of block) {
      const factor = d ^ rem[0];
      rem.copyWithin(0, 1);
      rem[eccCw - 1] = 0;
      for (let j = 0; j < eccCw; j++) {
        rem[j] ^= gfMul(gen[j + 1], factor);
      }
    }
    eccBlocks.push(Array.from(rem));
  }

  const finalCodewords: number[] = [];
  for (let col = 0; col <= shortLen; col++) {
    for (let b = 0; b < numBlocks; b++) {
      if (col < dataBlocks[b].length) {
        finalCodewords.push(dataBlocks[b][col]);
      }
    }
  }
  for (let col = 0; col < eccCw; col++) {
    for (let b = 0; b < numBlocks; b++) {
      finalCodewords.push(eccBlocks[b][col]);
    }
  }
  return finalCodewords;
}

/**
 * 绘制定位图案、校正图案、格式信息与掩码数据位，并以 4 模块静区输出 SVG 路径。
 */
function buildQrMatrixPath(
  ver: number,
  alignCenters: readonly number[],
  finalCodewords: number[]
): LocalQrSvgData {
  const size = 17 + ver * 4;
  const modules = Array.from({ length: size }, () => new Uint8Array(size));
  const isFunc = Array.from({ length: size }, () => new Uint8Array(size));

  const setFunc = (r: number, c: number, dark: boolean): void => {
    if (r < 0 || c < 0 || r >= size || c >= size) return;
    modules[r][c] = dark ? 1 : 0;
    isFunc[r][c] = 1;
  };

  const drawSquare = (
    top: number,
    left: number,
    half: number,
    ringFn: (dist: number) => boolean
  ): void => {
    for (let dr = -half; dr <= half; dr++) {
      for (let dc = -half; dc <= half; dc++) {
        setFunc(top + dr, left + dc, ringFn(Math.max(Math.abs(dr), Math.abs(dc))));
      }
    }
  };

  for (const [fr, fc] of [
    [3, 3],
    [3, size - 4],
    [size - 4, 3],
  ] as const) {
    drawSquare(fr, fc, 4, (dist) => dist !== 2 && dist !== 4);
  }
  for (let i = 8; i < size - 8; i++) {
    if (!isFunc[6][i]) setFunc(6, i, i % 2 === 0);
    if (!isFunc[i][6]) setFunc(i, 6, i % 2 === 0);
  }
  for (const ar of alignCenters) {
    for (const ac of alignCenters) {
      const overlapsFinder =
        (ar <= 8 && ac <= 8) ||
        (ar <= 8 && ac >= size - 8) ||
        (ar >= size - 8 && ac <= 8);
      if (!overlapsFinder) {
        drawSquare(ar, ac, 2, (dist) => dist !== 1);
      }
    }
  }

  for (let i = 0; i < 9; i++) {
    if (i !== 6) {
      isFunc[8][i] = 1;
      isFunc[i][8] = 1;
    }
  }
  for (let i = 0; i < 8; i++) {
    isFunc[8][size - 1 - i] = 1;
    isFunc[size - 1 - i][8] = 1;
  }
  setFunc(size - 8, 8, true);

  if (ver >= 7) {
    let vRem = ver << 12;
    for (let i = 17; i >= 12; i--) {
      if ((vRem >>> i) & 1) vRem ^= 0x1f25 << (i - 12);
    }
    const verBits = (ver << 12) | vRem;
    for (let i = 0; i < 18; i++) {
      const bit = ((verBits >>> i) & 1) === 1;
      const a = Math.floor(i / 3);
      const b = size - 11 + (i % 3);
      setFunc(a, b, bit);
      setFunc(b, a, bit);
    }
  }

  let bitIdx = 0;
  const totalBits = finalCodewords.length * 8;
  let upward = true;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < size; step++) {
      const r = upward ? size - 1 - step : step;
      for (let dx = 0; dx < 2; dx++) {
        const c = right - dx;
        if (isFunc[r][c]) continue;
        let dark = false;
        if (bitIdx < totalBits) {
          dark = ((finalCodewords[bitIdx >>> 3] >>> (7 - (bitIdx & 7))) & 1) === 1;
          bitIdx++;
        }
        if ((r + c) % 2 === 0) dark = !dark;
        modules[r][c] = dark ? 1 : 0;
      }
    }
    upward = !upward;
  }

  const fmtData = 0b01000;
  let fRem = fmtData << 10;
  for (let i = 14; i >= 10; i--) {
    if ((fRem >>> i) & 1) fRem ^= 0x537 << (i - 10);
  }
  const fmtBits = ((fmtData << 10) | fRem) ^ 0x5412;
  for (let i = 0; i <= 5; i++) modules[i][8] = (fmtBits >>> i) & 1;
  modules[7][8] = (fmtBits >>> 6) & 1;
  modules[8][8] = (fmtBits >>> 7) & 1;
  modules[8][7] = (fmtBits >>> 8) & 1;
  for (let i = 9; i < 15; i++) modules[8][14 - i] = (fmtBits >>> i) & 1;
  for (let i = 0; i < 8; i++) modules[8][size - 1 - i] = (fmtBits >>> i) & 1;
  for (let i = 8; i < 15; i++) modules[size - 15 + i][8] = (fmtBits >>> i) & 1;

  const quiet = QR_QUIET_ZONE_MODULES;
  const viewSize = size + quiet * 2;
  let pathD = '';
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (modules[r][c]) {
        pathD += `M${c + quiet},${r + quiet}h1v1h-1z`;
      }
    }
  }
  return {
    moduleCount: size,
    quietZoneModules: quiet,
    viewSize,
    pathD,
  };
}

/**
 * 生成自包含内联 `<svg>` 二维码字符串（强制 `#ffffff` 纯白背景与 4 模块静区）。
 */
export function renderLocalQrSvg(text: string): string {
  const { viewSize, pathD } = computeLocalQrSvgData(text);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${viewSize} ${viewSize}" shape-rendering="crispEdges" role="img" aria-label="TOTP QR Code"><rect width="100%" height="100%" fill="#ffffff"/><path d="${pathD}" fill="#000000"/></svg>`;
}

export const renderOtpAuthQrSvg = renderLocalQrSvg;
