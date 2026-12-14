import { fmtSignedUsd, parseStrictFiniteNumber } from '../utils/format';

/** 以符号和颜色共同呈现美元净盈亏，缺失与零值使用中性色。 */
export function PnlAmount({ value }: { value: unknown }) {
  const number = parseStrictFiniteNumber(value);
  const sign = number === null ? undefined : Math.sign(number);
  return <span data-sign={sign}>{fmtSignedUsd(number)}</span>;
}
