import { compareDecimal, displayDecimal } from '../components/ledger-display';
import { formatQuantTablePrice } from '../components/price-format';

const missing = (value: unknown): boolean => value === undefined || value === null || value === '';

/** Exact raw value for native tooltips; never round, coerce to Number or change the row. */
export const tradeHistoryExactValue = (value: unknown): string => missing(value) ? '' : String(value);

// This is explicitly a presentation fallback, not an exchange tick-size rule. Values below one
// retain four significant fractional digits, excluding leading decimal zeros.
const fallbackPriceScale = (decimal: string): number => {
  const unsigned = decimal.replace(/^[+-]/, '');
  const [whole, fraction = ''] = unsigned.split('.');
  if (whole.length >= 3) return 2;
  if (whole !== '0') return 4;
  const firstNonZero = fraction.search(/[1-9]/);
  return firstNonZero < 0 ? 4 : firstNonZero + 4;
};

export const formatTradeHistoryPrice = (symbol: string | undefined, runMode: string | undefined, value: unknown): string => {
  if (missing(value)) return '—';
  const decimal = displayDecimal(value);
  const sign = compareDecimal(decimal, '0');
  if (sign === undefined) return decimal;
  const scale = fallbackPriceScale(decimal);
  // The shared symbol catalog is populated from unauthenticated LIVE exchangeInfo. It is not
  // evidence of TESTNET/PAPER tick sizes, so never use its symbol rules for those accounts.
  const displaySymbol = runMode === 'LIVE' ? symbol : undefined;
  let formatted = formatQuantTablePrice(displaySymbol, decimal, scale);
  // An old trade may predate the current tick size. Never display a real nonzero trade as zero.
  if (sign !== 0 && compareDecimal(formatted, '0') === 0) {
    formatted = displayDecimal(value, scale);
    if (compareDecimal(formatted, '0') === 0) return decimal;
  }
  return formatted;
};

/** Ordinary ledger money uses two decimals; increase display scale only to preserve a tiny nonzero sign. */
export const formatTradeHistoryPnl = (value: unknown): string => {
  if (missing(value)) return '—';
  const decimal = displayDecimal(value);
  const sign = compareDecimal(decimal, '0');
  if (sign === undefined || sign === 0) return decimal;
  for (const scale of [2, 4, 8]) {
    const formatted = displayDecimal(value, scale);
    if (compareDecimal(formatted, '0') !== 0) return formatted;
  }
  return decimal;
};

/** Display each aggregated commission asset independently. The existing 手续费(U) heading
 * supplies the USDT unit, while every non-USDT asset always keeps its own suffix. */
export const formatTradeHistoryCommission = (value: unknown): string => {
  if (missing(value)) return '—';
  const raw = String(value);
  // Match the backend's complete "amount ASSET + amount ASSET" format, not arbitrary fragments.
  // Incomplete or unexpected legacy data stays verbatim, including unverified/zero states.
  const seen = new Set<string>();
  const formatted: string[] = [];
  for (const part of raw.split(' + ')) {
    const match = part.match(/^([+-]?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?) ([A-Za-z0-9]{2,20})$/);
    if (!match || match[0] !== part) return raw;
    const [, amount, asset] = match;
    const assetKey = asset.toUpperCase();
    const sign = compareDecimal(amount, '0');
    if (sign === undefined || seen.has(assetKey)) return raw;
    seen.add(assetKey);
    const usdt = assetKey === 'USDT';
    let display = displayDecimal(amount, usdt ? 4 : 8);
    if (sign !== 0 && compareDecimal(display, '0') === 0) {
      display = displayDecimal(amount, 8);
      if (compareDecimal(display, '0') === 0) display = displayDecimal(amount);
    }
    formatted.push(usdt ? display : `${display} ${asset}`);
  }
  return formatted.join(' + ');
};
