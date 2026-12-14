/**
 * 管控端本地 TOTP 二维码生成器导出入口（统一委托至 `@arb/web-core` 单一事实源，4 模块 ISO/IEC 18004 静区）。
 */

export {
  computeLocalQrSvgData,
  QR_QUIET_ZONE_MODULES,
  renderLocalQrSvg,
  renderOtpAuthQrSvg,
  type LocalQrSvgData,
} from '@arb/web-core';
