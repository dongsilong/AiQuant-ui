import { describe, expect, it } from 'vitest';
import { cacheQuantSymbolTickSize, formatQuantTablePrice } from '../components/price-format';
import { formatTradeHistoryPrice, formatTradeHistoryPnl, formatTradeHistoryCommission, tradeHistoryExactValue } from './trade-history-precision';
import historySource from './index.vue?raw';

describe('trade-history price and realized PnL display precision', () => {
  it('uses the existing tick-size formatter only for matching LIVE account metadata', () => {
    cacheQuantSymbolTickSize('MODEPRICEUSDT', '0.00000001', 8);
    expect(formatTradeHistoryPrice('MODEPRICEUSDT', 'LIVE', '0.123456789012345')).toBe('0.12345679');
    expect(formatTradeHistoryPrice('MODEPRICEUSDT', 'TESTNET', '0.123456789012345')).toBe('0.1235');
    expect(formatTradeHistoryPrice('MODEPRICEUSDT', 'PAPER', '0.123456789012345')).toBe('0.1235');
    expect(formatTradeHistoryPrice('MODEPRICEUSDT', undefined, '0.123456789012345')).toBe('0.1235');
    // Default shared callers still retain their original behavior.
    expect(formatQuantTablePrice('UNKNOWNMODEPRICEUSDT', '23.0546822307066408')).toBe('23.0546822307066408');
  });
  it('uses an explicit display-only fallback for unknown rules, high prices and low-price coins', () => {
    expect(formatTradeHistoryPrice('DELISTEDPRICEUSDT', 'LIVE', '47052.123456789')).toBe('47052.12');
    expect(formatTradeHistoryPrice('DELISTEDPRICEUSDT', 'LIVE', '1.987654321')).toBe('1.9877');
    expect(formatTradeHistoryPrice('DELISTEDPRICEUSDT', 'LIVE', '0.00945678')).toBe('0.009457');
    expect(formatTradeHistoryPrice('DELISTEDPRICEUSDT', 'TESTNET', '0.000000123456789')).toBe('0.0000001235');
    expect(formatTradeHistoryPrice('DELISTEDPRICEUSDT', 'TESTNET', '9007199254740993.125')).toBe('9007199254740993.13');
    expect(formatTradeHistoryPrice('DELISTEDPRICEUSDT', 'TESTNET', '1e-20')).toBe('0.00000000000000000001');
  });
  it('does not indicate a zero price if a stale/coarse rule would round a real trade to zero', () => {
    cacheQuantSymbolTickSize('COARSEPRICEUSDT', '1', 0);
    expect(formatTradeHistoryPrice('COARSEPRICEUSDT', 'LIVE', '0.00000456789')).toBe('0.000004568');
  });
  it('formats ordinary PnL in two decimals, but preserves signs of tiny nonzero amounts', () => {
    expect(formatTradeHistoryPnl('12.3456789')).toBe('12.35');
    expect(formatTradeHistoryPnl('-12.3456789')).toBe('-12.35');
    expect(formatTradeHistoryPnl('0.004567')).toBe('0.0046');
    expect(formatTradeHistoryPnl('-0.0000456789')).toBe('-0.00004568');
    expect(formatTradeHistoryPnl('-0.000000000000123')).toBe('-0.000000000000123');
    expect(formatTradeHistoryPnl('-0.000000')).toBe('0');
    expect(formatTradeHistoryPnl(null)).toBe('—');
    expect(formatTradeHistoryPrice(undefined, undefined, null)).toBe('—');
  });
  it('shows exact untouched raw values in all three tooltips and keeps the server filter path', () => {
    const raw = '9007199254740993.123456789000';
    expect(tradeHistoryExactValue(raw)).toBe(raw);
    expect(tradeHistoryExactValue(null)).toBe('');
    for (const key of ['entryPrice', 'closePrice', 'realizedPnl']) {
      expect(historySource).toContain(`:title="tradeHistoryExactValue(scope.row.${key})"`);
    }
    expect(historySource).toContain("key: 'openingStrategy'");
    expect(historySource).toContain('listTradeHistory({ ...query })');
    expect(historySource).toContain('accountRunMode(row.credentialId)');
  });
});


describe('trade-history commission display', () => {
  it('omits only the USDT suffix and rounds ordinary quantities to at most four decimals', () => {
    expect(formatTradeHistoryCommission('0.123456789012345678 USDT')).toBe('0.1235');
    expect(formatTradeHistoryCommission('1.23000000 USDT')).toBe('1.23');
    expect(formatTradeHistoryCommission('-0.123456789 USDT')).toBe('-0.1235');
    expect(formatTradeHistoryCommission('9007199254740993.12345 USDT')).toBe('9007199254740993.1235');
    expect(formatTradeHistoryCommission('0 USDT')).toBe('0');
    expect(formatTradeHistoryCommission('-0.0000 USDT')).toBe('0');
  });

  it('preserves tiny nonzero fees/rebates and other asset labels without combining them', () => {
    expect(formatTradeHistoryCommission('0.000000005 USDT')).toBe('0.00000001');
    expect(formatTradeHistoryCommission('-0.000000000000123 USDT')).toBe('-0.000000000000123');
    expect(formatTradeHistoryCommission('0.123456789012345678 USDT + 0.000000005 BNB')).toBe('0.1235 + 0.00000001 BNB');
    expect(formatTradeHistoryCommission('0.0000000000001 BNB + -0.00004 USDT + 1.234567891 ETH')).toBe('0.0000000000001 BNB + -0.00004 + 1.23456789 ETH');
    expect(formatTradeHistoryCommission('0 BNB + 0 USDT')).toBe('0 BNB + 0');
    expect(formatTradeHistoryCommission('2.345678901 USDC')).toBe('2.3456789 USDC');
  });

  it('does not change unknown, absent, malformed or repeated-asset evidence', () => {
    expect(formatTradeHistoryCommission(null)).toBe('—');
    expect(formatTradeHistoryCommission(undefined)).toBe('—');
    expect(formatTradeHistoryCommission('')).toBe('—');
    for (const raw of ['待核实', 'N/A', '0', '1.23', '1 USDT + 待核实', 'unexpected 1 USDT', '1 USDT + 2 USDT', '1 USDT+2 BNB', '1e-1001 USDT', '1. USDT', '1 USDT\n']) {
      expect(formatTradeHistoryCommission(raw)).toBe(raw);
    }
  });

  it('retains the precise original row values and renders the fee through a tooltip', () => {
    const raw = '0.123456789012345678 USDT + -0.0000000001 BNB';
    expect(tradeHistoryExactValue(raw)).toBe(raw);
    expect(historySource).toContain(':title="tradeHistoryExactValue(scope.row.commission)"');
    expect(historySource).toContain('formatTradeHistoryCommission(scope.row.commission)');
    expect(historySource).toContain("label: '手续费(U)'");
    expect(historySource).toContain("key: 'openingStrategy'");
    expect(historySource).toContain('listTradeHistory({ ...query })');
  });
});
