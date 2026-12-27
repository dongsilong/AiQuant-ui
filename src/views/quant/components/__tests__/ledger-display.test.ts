import { describe, expect, it } from 'vitest';
import { displayCommission, displayDecimal, tradeDecisionReason } from '../ledger-display';

describe('tradeDecisionReason', () => {
  it.each([
    ['OPEN', 'LONG', '开多仓执行请求'],
    ['OPEN', 'SHORT', '开空仓执行请求'],
    ['CLOSE', 'LONG', '平多仓执行请求'],
    ['CLOSE', 'SHORT', '平空仓执行请求'],
    ['OPEN', undefined, '开仓执行请求（方向未确认）'],
    ['CLOSE', 'BOTH', '平仓执行请求（方向未确认）'],
    ['UNKNOWN', 'LONG', '交易执行请求（操作未确认）']
  ])('explains generic %s %s requests without guessing', (operation, direction, expected) => {
    expect(tradeDecisionReason({ reason: '执行请求', operation, direction })).toBe(expected);
  });

  it('identifies only verified close reservation namespaces without assuming specific trigger conditions', () => {
    const stop = 'dualhedge-stop-trigger:2136106984796123138:82009ac3-e6a5-4bd3-970f-9dd8ff12aa90';
    const exit = 'dh-exit:f228bab4-01a7-4fe1-929c-e157433338c2';
    expect(tradeDecisionReason({ reason: '执行请求', operation: 'CLOSE', direction: 'SHORT', idempotencyKey: stop }))
      .toBe('保护兜底：平空仓执行请求');
    expect(tradeDecisionReason({ reason: '执行请求', operation: 'CLOSE', direction: 'LONG', idempotencyKey: exit }))
      .toBe('策略实时退出：平多仓执行请求');
    expect(tradeDecisionReason({ reason: '执行请求', operation: 'CLOSE', direction: 'LONG', idempotencyKey: 'dh-exit:invalid' }))
      .toBe('平多仓执行请求');
    expect(tradeDecisionReason({ reason: '执行请求', operation: 'OPEN', direction: 'SHORT', idempotencyKey: stop }))
      .toBe('开空仓执行请求');
    expect(tradeDecisionReason({ reason: '硬止损已触发', operation: 'CLOSE', direction: 'SHORT', idempotencyKey: stop }))
      .toBe('硬止损已触发');
  });

  it('keeps detailed causes, failure text and empty values unchanged', () => {
    expect(tradeDecisionReason({ reason: '首次止盈：达到首次止盈率', operation: 'CLOSE', direction: 'LONG' }))
      .toBe('首次止盈：达到首次止盈率');
    expect(tradeDecisionReason({ reason: '执行请求失败：订单未确认', operation: 'OPEN', direction: 'SHORT' }))
      .toBe('执行请求失败：订单未确认');
    expect(tradeDecisionReason({ reason: '', operation: 'OPEN' })).toBe('');
    expect(tradeDecisionReason({})).toBe('-');
  });
});

describe('displayDecimal', () => {
  it('preserves existing full precision when no display scale is supplied', () => {
    expect(displayDecimal('23.0546822307066408')).toBe('23.0546822307066408');
    expect(displayDecimal('23.050000000')).toBe('23.05');
  });

  it('rounds to a maximum display scale using decimal strings', () => {
    expect(displayDecimal('23.0546822307066408', 8)).toBe('23.05468223');
    expect(displayDecimal('23.0546822397066408', 8)).toBe('23.05468224');
    expect(displayDecimal('9007199254740993.123456789', 8)).toBe('9007199254740993.12345679');
  });

  it('expands scientific notation and normalizes rounded negative zero', () => {
    expect(displayDecimal('2.30546822307066408e1', 8)).toBe('23.05468223');
    expect(displayDecimal('-0.000000004', 8)).toBe('0');
  });

  it('supports zero decimal places', () => {
    expect(displayDecimal('23.5', 0)).toBe('24');
  });
});


describe('displayCommission', () => {
  it('rounds each asset amount independently and preserves asset labels', () => {
    expect(displayCommission('0.123456789012345678 USDT + 0.000000005 BNB'))
      .toBe('0.12345679 USDT + 0.00000001 BNB');
  });

  it('preserves non-numeric commission states and handles missing values', () => {
    expect(displayCommission('待核实')).toBe('待核实');
    expect(displayCommission(null)).toBe('—');
  });
});
