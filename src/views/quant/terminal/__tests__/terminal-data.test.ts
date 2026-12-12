import { describe, expect, it } from 'vitest';
import {
  accountTrade,
  accountStreamRetryDelay,
  exactCloseQuantity,
  decimalSign,
  marketEventPrice,
  marketKlineSnapshot,
  decimalCompare,
  decimalMaxStrings,
  decimalAddStrings,
  decimalPercentChange,
  decimalToFixed,
  exactIntegerId,
  liveTradePage,
  mergeAccountPosition,
  mergePositionSnapshots,
  mergePositionSymbolSnapshot,
  mergeTrades,
  parseBinanceAccountEvent,
  positionMetrics,
  positionMetricStrings,
  aggregateLivePositionPnl,
  aggregateSnapshotPositionPnl,
  positionMaximumReturnRate,
  positionLadderMetrics,
  protectionPrices,
  protectionPriceLines,
  terminalMarketSubscriptions,
  slopeTelemetrySource,
  slopeBlockReasonLabel,
  updateOrders,
  updateProtectionOrders
} from '../terminal-data';
const position = {
  symbol: 'PUMPUSDT',
  side: 'LONG',
  quantity: '100',
  entryPrice: '2',
  markPrice: '2.01',
  unrealizedPnl: '1',
  liquidationPrice: '1',
  margin: '20.1',
  leverage: 10
};
const fill = {
  s: 'PUMPUSDT',
  S: 'BUY',
  x: 'TRADE',
  X: 'PARTIALLY_FILLED',
  i: 123,
  t: 456,
  l: '2',
  L: '3',
  rp: '0',
  n: '0.01',
  T: 1000
};
describe('realtime slope telemetry source and readiness', () => {
  it('distinguishes Runtime decision telemetry from read-only monitor telemetry', () => {
    expect(slopeTelemetrySource({ instanceId: '42' })).toBe('RUNTIME');
    expect(slopeTelemetrySource({ instanceId: null })).toBe('MONITOR');
    expect(slopeTelemetrySource({ dataSource: 'MONITOR', instanceId: '42' })).toBe('MONITOR');
  });

  it('provides actionable labels for unavailable slope inputs', () => {
    expect(slopeBlockReasonLabel('REFERENCE_KLINE_MISSING')).toBe('参考K线不足');
    expect(slopeBlockReasonLabel('WAITING_FOR_LIVE_MARKET_EVENT')).toBe('等待实时行情');
    expect(slopeBlockReasonLabel('RUNTIME_LEASE_NOT_READY')).toBe('策略运行租约未就绪');
    expect(slopeBlockReasonLabel('REPLAY_EVENT')).toBe('行情恢复回放中');
    expect(slopeBlockReasonLabel('STALE_EVENT')).toBe('行情已过期');
    expect(slopeBlockReasonLabel('EXCHANGE_EVENT_STALE')).toBe('交易所行情已过期');
    expect(slopeBlockReasonLabel('STRATEGY_STATE_REFRESH_REQUIRED')).toBe('策略状态正在刷新');
    expect(slopeBlockReasonLabel('SUBSCRIPTION_FAILED')).toBe('行情订阅失败');
    expect(slopeBlockReasonLabel('UNKNOWN_REASON')).toBe('数据暂不可用');
  });
});

describe('position maximum return calculation', () => {
  const history = {
    credentialId: 'account-1',
    symbol: 'PUMPUSDT',
    direction: 'LONG',
    entryPrice: '2',
    initialPositionQty: '100',
    initialMargin: '20',
    maximumReturnRate: '12.5',
    highestPriceSinceEntry: '2.2',
    lowestPriceSinceEntry: '1.9'
  };

  it('uses the persisted peak from Binance-style return-rate samples instead of reconstructing it from trade-price extrema', () => {
    expect(positionMaximumReturnRate(position, 'account-1', [history])).toBe('12.5');
  });

  it('uses the persisted return-rate peak for a short position', () => {
    expect(
      positionMaximumReturnRate({ ...position, side: 'SHORT', quantity: '-100' }, 'account-1', [
        { ...history, direction: 'SHORT' }
      ])
    ).toBe('12.5');
  });

  it('never reports a maximum below the currently displayed return rate', () => {
    expect(positionMaximumReturnRate(position, 'account-1', [history], '105')).toBe('105');
  });

  it('uses current return rate as the maximum until a higher live sample arrives', () => {
    expect(positionMaximumReturnRate(position, 'account-1', [], '10')).toBe('10');
  });

  it('does not derive the maximum from the strategy trade-price extrema', () => {
    expect(positionMaximumReturnRate(position, 'account-1', [
      { ...history, maximumReturnRate: undefined, highestPriceSinceEntry: '2.5' }
    ], '7')).toBe('7');
  });

  it('does not attach a previous position peak to a new entry at a different price', () => {
    expect(positionMaximumReturnRate({ ...position, entryPrice: '2.5' }, 'account-1', [history], '4')).toBe('4');
  });

  it('preserves return-rate precision beyond the JavaScript safe integer range', () => {
    expect(positionMaximumReturnRate(position, 'account-1', [
      { ...history, maximumReturnRate: '9007199254740993.123' }
    ])).toBe('9007199254740993.123');
  });
});

describe('kline slope ladder metrics', () => {
  const ladderHistory = {
    id: 'state-1',
    instanceId: 'instance-1',
    positionId: 'position-1',
    positionCycleKey: 'cycle-1',
    credentialId: 'account-1',
    pluginCode: 'kline_slope_rate',
    status: 'OPEN',
    symbol: 'PUMPUSDT',
    direction: 'LONG',
    entryPrice: '2',
    positionQty: '50',
    frozenLeverage: 10,
    highestPriceSinceEntry: '2.2',
    lowestPriceSinceEntry: '1.9',
    highestStep: 2,
    confirmedProtectionStep: 1,
    updatedAt: '2026-11-11 12:00:00'
  };

  it('uses the backend-computed contract-price peak ROI and returns both step states', () => {
    expect(positionLadderMetrics(position, 'account-1', [{ ...ladderHistory, ladderMaximumReturnRate: '100' }])).toEqual({
      maximumReturnRate: '100',
      highestStep: 2,
      confirmedProtectionStep: 1
    });
  });

  it('does not reconstruct ladder ROI on the client when the backend value is absent', () => {
    expect(positionLadderMetrics(position, 'account-1', [ladderHistory])).toEqual({
      highestStep: 2,
      confirmedProtectionStep: 1
    });
  });

  it('prefers the backend-pushed contract-price return rate and accepts event-only initial quantity', () => {
    const event = {
      ...ladderHistory,
      positionQty: undefined,
      initialPositionQty: '50',
      ladderMaximumReturnRate: '123.456789'
    };
    expect(positionLadderMetrics(position, 'account-1', [event])).toEqual({
      maximumReturnRate: '123.456789',
      highestStep: 2,
      confirmedProtectionStep: 1
    });
  });

  it('does not mix another plugin, account, symbol, direction or closed position into ladder metrics', () => {
    const unrelated = [
      { ...ladderHistory, pluginCode: 'ema_cross_rate', highestPriceSinceEntry: '3' },
      { ...ladderHistory, credentialId: 'other-account', highestStep: 9 },
      { ...ladderHistory, symbol: 'BTCUSDT', highestStep: 9 },
      { ...ladderHistory, direction: 'SHORT', highestStep: 9 },
      { ...ladderHistory, status: 'CLOSED', highestStep: 9 }
    ];
    expect(positionLadderMetrics(position, 'account-1', unrelated)).toEqual({});
  });
});

describe('account SSE reconnect backoff', () => {
  it('backs off lease conflicts and caps the retry interval', () => {
    expect([0, 1, 2, 3, 4, 5].map(count => accountStreamRetryDelay(count, true))).toEqual([
      5000, 10000, 20000, 30000, 30000, 30000
    ]);
  });

  it('uses a shorter bounded backoff for transient transport failures', () => {
    expect([0, 1, 2, 3, 4].map(count => accountStreamRetryDelay(count))).toEqual([
      3000, 6000, 12000, 24000, 30000
    ]);
  });
});

describe('exact decimal position quantity checks', () => {
  it('recognizes positive, negative and zero quantities without floating-point conversion', () => {
    expect(decimalSign('0.00000000000000000001')).toBe(1);
    expect(decimalSign('-12345678901234567890.0000000000000001')).toBe(-1);
    expect(decimalSign('0.00000000000000000000')).toBe(0);
    expect(decimalSign('invalid')).toBeUndefined();
  });
});

describe('market KLINE decimal contract', () => {
  const kline = {
    openTime: '2026-12-12T00:00:00Z',
    closeTime: '2026-12-12T00:14:59.999Z',
    open: '9007199254740993.123456789',
    high: '9007199254740994.123456789',
    low: '9007199254740992.123456789',
    close: '9007199254740993.000000001',
    volume: '0.00000000000000000001',
    closed: false
  };

  it('preserves high-precision OHLCV decimal strings', () => {
    expect(marketKlineSnapshot(kline)).toBe(kline);
  });

  it('rejects numeric OHLCV values and malformed timestamps', () => {
    expect(marketKlineSnapshot({ ...kline, open: Number.MAX_SAFE_INTEGER + 1 })).toBeUndefined();
    expect(marketKlineSnapshot({ ...kline, volume: 0.000001 })).toBeUndefined();
    expect(marketKlineSnapshot({ ...kline, openTime: 'invalid' })).toBeUndefined();
  });

  it('allows zero volume but rejects negative volume and non-positive prices', () => {
    expect(marketKlineSnapshot({ ...kline, volume: '0' })).toBeDefined();
    expect(marketKlineSnapshot({ ...kline, volume: '-0.1' })).toBeUndefined();
    expect(marketKlineSnapshot({ ...kline, low: '0' })).toBeUndefined();
  });
});

describe('exact decimal comparisons', () => {
  it('accepts only positive decimal strings for market event prices', () => {
    expect(marketEventPrice('9007199254740993.123456789')).toBe('9007199254740993.123456789');
    expect(marketEventPrice('1e-8')).toBe('1e-8');
    expect(marketEventPrice(Number.MAX_SAFE_INTEGER + 1)).toBeUndefined();
    expect(marketEventPrice('0')).toBeUndefined();
    expect(marketEventPrice('-1')).toBeUndefined();
    expect(marketEventPrice('invalid')).toBeUndefined();
  });

  it('compares values beyond Number precision and selects the exact maximum', () => {
    expect(decimalCompare('9007199254740993.01', '9007199254740993.1')).toBe(-1);
    expect(decimalCompare('0.0000000000000000002', '0.0000000000000000001')).toBe(1);
    expect(decimalMaxStrings('9007199254740993.01', '9007199254740993.1')).toBe('9007199254740993.1');
    expect(decimalCompare('invalid', '1')).toBeUndefined();
  });
});

describe('terminal market stream subscriptions', () => {
  it('combines chart and position symbols, using the chart interval when symbols match', () => {
    expect(
      terminalMarketSubscriptions({ symbol: 'BTCUSDT', interval: '15m' }, [
        { symbol: 'BTCUSDT', quantity: '1' },
        { symbol: 'ETHUSDT', quantity: '-2' },
        { symbol: 'XRPUSDT', quantity: '0' }
      ])
    ).toEqual([
      { symbol: 'BTCUSDT', interval: '15m' },
      { symbol: 'ETHUSDT', interval: '1m' }
    ]);
  });
});

describe('exact close order quantity', () => {
  it('preserves all fractional digits instead of rounding through JavaScript number', () => {
    expect(exactCloseQuantity('-0.000000001234567890123456')).toBe('0.000000001234567890123456');
    expect(exactCloseQuantity('123456789012345678.001')).toBe('123456789012345678.001');
  });
  it('rejects malformed and empty/zero quantities', () => {
    for (const text of ['0', '-0.0000', '', 'NaN', 'Infinity', '1e9']) {
      expect(exactCloseQuantity(text)).toBeUndefined();
    }
  });
});

describe('Binance 64-bit ID precision', () => {
  it('preserves unsafe order, trade and algo numeric JSON tokens before parsing', () => {
    const raw = parseBinanceAccountEvent(
      '{"e":"ORDER_TRADE_UPDATE","o":{"s":"BTCUSDT","i":9007199254740993,"t":9007199254740995,"aid":9007199254740997,"X":"NEW"}}'
    );
    const order = raw.o as Record<string, unknown>;
    expect(order.i).toBe('9007199254740993');
    expect(order.t).toBe('9007199254740995');
    expect(order.aid).toBe('9007199254740997');
    expect(updateOrders([], { ...order, q: '1', z: '0', p: '1' })[0]?.orderId).toBe('9007199254740993');
  });
  it('fails closed on unsafe JavaScript numeric IDs that are already rounded', () => {
    expect(exactIntegerId(Number('9007199254740993'))).toBeUndefined();
    expect(exactIntegerId('9007199254740993')).toBe('9007199254740993');
    expect(exactIntegerId(-1)).toBeUndefined();
  });
  it('preserves distinct unsafe algo IDs when applying protection updates', () => {
    const first = parseBinanceAccountEvent(
      '{"e":"ALGO_UPDATE","o":{"s":"BTCUSDT","aid":9007199254740993,"X":"NEW","S":"SELL","ps":"LONG","o":"STOP_MARKET","q":"1","tp":"60000"}}'
    );
    const second = parseBinanceAccountEvent(
      '{"e":"ALGO_UPDATE","o":{"s":"BTCUSDT","aid":9007199254740995,"X":"NEW","S":"SELL","ps":"LONG","o":"STOP_MARKET","q":"1","tp":"59000"}}'
    );
    const firstOrder = first.o as Record<string, unknown>;
    const secondOrder = second.o as Record<string, unknown>;
    const rows = updateProtectionOrders(
      updateProtectionOrders([], firstOrder, 1000),
      secondOrder,
      1001
    );

    expect(rows.map(row => row.algoId).toSorted()).toEqual(['9007199254740993', '9007199254740995']);
    expect(rows).toHaveLength(2);
  });
  it('deduplicates distinct high-ID fills without collision', () => {
    const raw = parseBinanceAccountEvent(
      '{"e":"ORDER_TRADE_UPDATE","o":{"s":"BTCUSDT","S":"BUY","x":"TRADE","i":9007199254740993,"t":9007199254740995,"l":"1","L":"2","T":1000}}'
    );
    const first = accountTrade(raw.o as Record<string, unknown>, 'credential', () => '2026-10-14 00:00:00')!;
    expect(first.exchangeTradeId).toBe('9007199254740995');
    const next = { ...first, id: 'BTCUSDT:9007199254740997', exchangeTradeId: '9007199254740997' };
    expect(mergeTrades([first], [next])).toHaveLength(2);
  });
});

describe('terminal account data', () => {
  it('does not calculate a loss from a missing mark', () => {
    const result = positionMetrics({ ...position, markPrice: '0', unrealizedPnl: '0', margin: '' });
    expect(result.unrealizedPnl).toBe('0');
    expect(result.markPrice).toBeUndefined();
    expect(result.returnRate).toBeUndefined();
  });
  it('keeps server PnL until an actual mark arrives', () => {
    expect(positionMetrics({ ...position, unrealizedPnl: '0.9' }).unrealizedPnl).toBe('0.9');
    expect(positionMetrics(position, '2.02').unrealizedPnl).toBe('2');
  });
  it('uses complete exchange snapshot PnL when live marks are unavailable', () => {
    const second = { ...position, symbol: 'ETHUSDT', side: 'SHORT', quantity: '-2', unrealizedPnl: '3' };
    expect(aggregateSnapshotPositionPnl([position, second])).toBe('4');
    expect(aggregateSnapshotPositionPnl([])).toBe('0');
  });
  it('adds fractional PnL values without binary floating-point accumulation', () => {
    const first = { ...position, quantity: '1', unrealizedPnl: '0.1' };
    const second = { ...position, symbol: 'ETHUSDT', quantity: '1', unrealizedPnl: '0.2' };
    expect(aggregateSnapshotPositionPnl([first, second])).toBe('0.3');
  });
  it('preserves precision beyond the JavaScript safe integer range when aggregating snapshot PnL', () => {
    const first = { ...position, quantity: '1', unrealizedPnl: '9007199254740993.1' };
    const second = { ...position, symbol: 'ETHUSDT', quantity: '1', unrealizedPnl: '0.2' };
    expect(aggregateSnapshotPositionPnl([first, second])).toBe('9007199254740993.3');
  });
  it('preserves tiny live PnL without converting the aggregate to Number', () => {
    const tiny = {
      ...position,
      quantity: '0.000000000000000003',
      entryPrice: '100000000000000000000',
      unrealizedPnl: '0'
    };
    const marks = new Map([['PUMPUSDT', { price: '100000000000000000001', receivedAt: 10000 }]]);
    expect(aggregateLivePositionPnl([tiny], marks, 10000)).toBe('0.000000000000000003');
  });
  it('keeps single-position monetary display values exact beyond Number precision', () => {
    const result = positionMetricStrings({
      ...position,
      quantity: '9007199254740993.123',
      entryPrice: '1',
      markPrice: '2',
      unrealizedPnl: '0',
      margin: '0',
      leverage: 1
    }, '2');
    expect(result.unrealizedPnlText).toBe('9007199254740993.123');
    expect(result.notionalText).toBe('18014398509481986.246');
    expect(result.returnRateText).toBe('50');
  });
  it('preserves tiny single-position monetary values and ROI as decimal strings', () => {
    const result = positionMetricStrings({
      ...position,
      quantity: '0.000000000000000003',
      entryPrice: '100000000000000000000',
      markPrice: '100000000000000000001',
      unrealizedPnl: '0.000000000000000003',
      margin: '0.000000000000000003',
      leverage: 1
    });
    expect(result.unrealizedPnlText).toBe('0.000000000000000003');
    expect(result.markPriceText).toBe('100000000000000000001');
    expect(result.notionalText).toBe('300.000000000000000003');
    expect(result.returnRateText).toBe('100');
  });
  it('calculates notional and PnL from high-precision decimal quantity and price strings', () => {
    const result = positionMetrics({
      ...position,
      quantity: '0.000000000000000003',
      entryPrice: '100000000000000000000',
      markPrice: '100000000000000000001',
      unrealizedPnl: '0'
    }, '100000000000000000001');
    expect(result.unrealizedPnl).toBe('0.000000000000000003');
    expect(result.notional).toBe('300.000000000000000003');
  });
  it('does not calculate snapshot PnL when any open position lacks a valid exchange PnL', () => {
    expect(aggregateSnapshotPositionPnl([{ ...position, unrealizedPnl: '' }])).toBeUndefined();
    expect(aggregateSnapshotPositionPnl([{ ...position, quantity: '' }])).toBeUndefined();
  });
  it('sums PnL from fresh marks across all open positions', () => {
    const second = { ...position, symbol: 'ETHUSDT', side: 'SHORT', quantity: '-2', entryPrice: '100', markPrice: '99' };
    const marks = new Map([
      ['PUMPUSDT', { price: '2.02', receivedAt: 10000 }],
      ['ETHUSDT', { price: '99', receivedAt: 10000 }]
    ]);
    expect(aggregateLivePositionPnl([position, second], marks, 10000)).toBe('4');
  });
  it('does not treat a missing, stale or invalid position mark as live PnL', () => {
    expect(aggregateLivePositionPnl([position], new Map(), 10000)).toBeUndefined();
    expect(aggregateLivePositionPnl([position], new Map([['PUMPUSDT', { price: '2.02', receivedAt: 6000 }]]), 10000)).toBeUndefined();
    for (const price of ['0', '-1', 'invalid']) {
      expect(aggregateLivePositionPnl([position], new Map([['PUMPUSDT', { price, receivedAt: 10000 }]]), 10000)).toBeUndefined();
    }
  });
  it('returns zero only for a verified empty position list', () => {
    expect(aggregateLivePositionPnl([], new Map(), 10000)).toBe('0');
  });
  it('values a negative BOTH position as short', () => {
    const result = positionMetrics({ ...position, side: 'BOTH', quantity: '-100' }, '1.98');
    expect(result.unrealizedPnl).toBe('2');
    expect(result.returnRate).toBe('10.1010101');
  });
  it('preserves snapshot fields absent from ACCOUNT_UPDATE and ignores isolated wallet', () => {
    const result = mergeAccountPosition(position, {
      s: 'PUMPUSDT',
      ps: 'LONG',
      pa: '100',
      ep: '2',
      up: '0',
      iw: '999'
    });
    expect(result.markPrice).toBe('2.01');
    expect(result.margin).toBe('20.1');
    expect(result.leverage).toBe(10);
    expect(result.liquidationPrice).toBe('1');
    expect(result.unrealizedPnl).toBe('0');
  });
  it('leaves new position metadata unknown until snapshot hydration', () => {
    const result = mergeAccountPosition(undefined, {
      s: 'PUMPUSDT',
      ps: 'LONG',
      pa: '100',
      ep: '2',
      up: '0',
      iw: '999'
    });
    expect(result.margin).toBe('');
    expect(positionMetrics(result).returnRate).toBeUndefined();
  });
  it('rejects numeric JSON values for account position decimals', () => {
    const result = mergeAccountPosition(position, {
      pa: Number.MAX_SAFE_INTEGER + 1,
      ep: 2.01,
      up: 0.123456789
    });
    expect(result.quantity).toBe(position.quantity);
    expect(result.entryPrice).toBe(position.entryPrice);
    expect(result.unrealizedPnl).toBe(position.unrealizedPnl);
  });

  it('rejects numeric JSON values for trade decimals', () => {
    expect(accountTrade({
      ...fill,
      l: Number.MAX_SAFE_INTEGER + 1,
      L: 2.123456789
    }, 'account', () => '2026-10-09 12:00:00')).toBeUndefined();
    expect(accountTrade({
      ...fill,
      n: 0.123456789
    }, 'account', () => '2026-10-09 12:00:00')).toBeUndefined();
  });

  it('uses last fill quantity and price and deduplicates replay', () => {
    const trade = accountTrade(fill, 'account', () => '2026-10-09 12:00:00')!;
    expect(trade.quantity).toBe('2');
    expect(trade.price).toBe('3');
    expect(mergeTrades([trade], [trade])).toHaveLength(1);
  });
  it('preserves REST-enriched trade identity when a live duplicate arrives', () => {
    const trade = accountTrade(fill, 'account', () => '2026-10-09 12:00:00')!;
    const enriched = { ...trade, customerName: '账户客户', userId: 'user-1', userName: '交易用户' };
    const [merged] = mergeTrades([enriched], [trade]);
    expect(merged.customerName).toBe('账户客户');
    expect(merged.userId).toBe('user-1');
    expect(merged.userName).toBe('交易用户');
    expect(merged.quantity).toBe(trade.quantity);
    expect(merged.price).toBe(trade.price);
  });

  it('accepts tiny positive exchange quantities and prices without Number underflow', () => {
    const trade = accountTrade({
      ...fill,
      l: '0.00000000000000000000000000000000000001',
      L: '0.00000000000000000000000000000000000002'
    }, 'account', () => '2026-10-09 12:00:00');
    expect(trade?.quantity).toBe('0.00000000000000000000000000000000000001');
    expect(trade?.price).toBe('0.00000000000000000000000000000000000002');
  });
  it('ignores non-trade order updates', () => {
    expect(accountTrade({ ...fill, x: 'NEW' }, 'account', String)).toBeUndefined();
  });
  it('does not stringify numeric order decimals from raw account events', () => {
    const rows = updateOrders([], { ...fill, q: Number.MAX_SAFE_INTEGER + 1, z: 0.1, p: 2.123456789 });
    expect(rows[0]?.originalQuantity).toBe('');
    expect(rows[0]?.executedQuantity).toBe('');
    expect(rows[0]?.price).toBe('');
  });

  it('keeps partial orders but removes filled and expired-in-match orders', () => {
    const rows = updateOrders([], { ...fill, q: '5', z: '2', p: '3' });
    expect(rows).toHaveLength(1);
    expect(updateOrders(rows, { ...fill, X: 'FILLED' })).toHaveLength(0);
    expect(updateOrders(rows, { ...fill, X: 'EXPIRED_IN_MATCH' })).toHaveLength(0);
  });
  it('clears initial margin when position size changes until hydration', () => {
    const result = mergeAccountPosition(position, { pa: '50', up: '0.5' });
    expect(result.margin).toBe('');
    expect(positionMetrics(result).returnRate).toBeUndefined();
  });
  it('keeps snapshot positions while adding a newer account position event', () => {
    const other = { ...position, symbol: 'ETHUSDT' };
    const changed = new Map([
      ['PUMPUSDT:LONG', { revision: 2, row: { ...position, quantity: '5' } }]
    ]);

    expect(mergePositionSnapshots([other], changed, 1)).toEqual([other, { ...position, quantity: '5' }]);
  });

  it('does not restore a position closed after the snapshot request started', () => {
    const changed = new Map([['PUMPUSDT:LONG', { revision: 2 }]]);

    expect(mergePositionSnapshots([position], changed, 1)).toEqual([]);
  });

  it('preserves a newer position event while enriching metadata from snapshot', () => {
    const current = { ...position, quantity: '50', unrealizedPnl: '0.5', margin: '', markPrice: '' };
    const changed = new Map([['PUMPUSDT:LONG', { revision: 2, row: current }]]);
    const result = mergePositionSnapshots([position], changed, 1)[0]!;
    expect(result.quantity).toBe('50');
    expect(result.unrealizedPnl).toBe('0.5');
    expect(result.markPrice).toBe('2.01');
    expect(result.margin).toBe('');
  });
  it('accepts a full authoritative snapshot if no newer events arrived', () => {
    expect(mergePositionSnapshots([position], new Map(), 0)).toEqual([position]);
  });

  it('replaces only the requested symbol after a position confirmation', () => {
    const other = { ...position, symbol: 'ETHUSDT' };
    expect(mergePositionSymbolSnapshot([position, other], [], 'PUMPUSDT', new Map(), 0)).toEqual([other]);
    expect(mergePositionSymbolSnapshot([other], [{ ...position, quantity: '50' }], 'PUMPUSDT', new Map(), 0)).toEqual([
      other,
      { ...position, quantity: '50' }
    ]);
  });

  it('keeps a position event newer than a symbol confirmation request', () => {
    const newer = { ...position, quantity: '25' };
    const changes = new Map([['PUMPUSDT:LONG', { revision: 2, row: newer }]]);
    expect(mergePositionSymbolSnapshot([position], [], 'PUMPUSDT', changes, 1)).toEqual([newer]);
  });
});

const protection = {
  symbol: 'PUMPUSDT',
  algoId: '123',
  clientAlgoId: 'protect',
  status: 'NEW',
  side: 'SELL',
  positionSide: 'LONG',
  type: 'STOP_MARKET',
  quantity: '100',
  triggerPrice: '1.8',
  updateTime: '',
  reduceOnly: false,
  closePosition: false
};
describe('terminal protection and pagination', () => {
  it('builds chart lines only from active exchange protections for the selected symbol and open position', () => {
    expect(protectionPriceLines([position, { ...position, symbol: 'BTCUSDT' }], [
      protection,
      { ...protection, algoId: '124', type: 'TAKE_PROFIT_MARKET', triggerPrice: '2.2' },
      { ...protection, algoId: '125', status: 'CANCELED', triggerPrice: '1.7' },
      { ...protection, algoId: '126', quantity: null, triggerPrice: null, closePosition: true }
    ], 'PUMPUSDT')).toEqual([
      { value: 2.2, kind: 'takeProfit' },
      { value: 1.8, kind: 'stopLoss' }
    ]);
  });

  it('matches active protection by symbol, position side and closing side', () => {
    const prices = protectionPrices(position, [
      protection,
      { ...protection, algoId: '124', type: 'TAKE_PROFIT_MARKET', triggerPrice: '2.2' },
      { ...protection, symbol: 'BTCUSDT', triggerPrice: '999' },
      { ...protection, side: 'BUY', triggerPrice: '99' }
    ]);
    expect(prices.stopLoss).toEqual(['1.8']);
    expect(prices.takeProfit).toEqual(['2.2']);
  });
  it('does not label an entry order as BOTH-position protection', () => {
    expect(protectionPrices({ ...position, side: 'BOTH' }, [{ ...protection, positionSide: 'BOTH' }]).stopLoss).toEqual(
      []
    );
    expect(
      protectionPrices({ ...position, side: 'BOTH' }, [{ ...protection, positionSide: 'BOTH', reduceOnly: true }])
        .stopLoss
    ).toEqual(['1.8']);
  });
  it('shows multiple protection levels and excludes finished orders', () => {
    expect(
      protectionPrices(position, [
        protection,
        { ...protection, algoId: '124', triggerPrice: '1.9' },
        { ...protection, status: 'FINISHED', triggerPrice: '9' }
      ]).stopLoss
    ).toEqual(['1.8', '1.9']);
  });
  it('consumes algo updates independently of normal order IDs', () => {
    const raw = {
      s: 'PUMPUSDT',
      aid: 123,
      caid: 'protect',
      X: 'NEW',
      S: 'SELL',
      ps: 'LONG',
      o: 'STOP_MARKET',
      q: '100',
      tp: '1.8',
      R: true,
      cp: false
    };
    const rows = updateProtectionOrders([], raw, 1000);
    expect(rows[0]?.triggerPrice).toBe('1.8');
    expect(updateProtectionOrders(rows, { ...raw, X: 'FINISHED' }, 1001)).toEqual([]);
    expect(updateProtectionOrders(rows, { ...raw, X: 'CANCELED' }, 1001)).toEqual([]);
  });
  it('limits live fills to the first page and leaves older pages unchanged', () => {
    const trade = accountTrade(fill, 'account', () => '2026-10-09 12:00:00')!;
    const older = { ...trade, exchangeTradeId: '1', tradeTime: '2026-10-08 12:00:00' };
    expect(liveTradePage([older], trade, 1, 1)).toEqual([trade]);
    expect(liveTradePage([older], trade, 2, 1)).toEqual([older]);
  });
});


describe('exact account equity and daily return calculations', () => {
  it('adds wallet balance and unrealized PnL without losing decimal digits', () => {
    expect(decimalAddStrings('9007199254740993.01', '0.09')).toBe('9007199254740993.1');
    expect(decimalAddStrings('100.10', '-0.20')).toBe('99.9');
  });

  it('calculates daily percentage return with decimal division', () => {
    expect(decimalPercentChange('110.00', '100')).toBe('10');
    expect(decimalPercentChange('99.9', '100')).toBe('-0.1');
    expect(decimalPercentChange('100', '0')).toBeUndefined();
    expect(decimalPercentChange('invalid', '100')).toBeUndefined();
  });

  it('formats fixed decimal places with decimal rounding', () => {
    expect(decimalToFixed('9007199254740993.125', 2)).toBe('9007199254740993.13');
    expect(decimalToFixed('-1.235', 2)).toBe('-1.24');
    expect(decimalToFixed('1.2', 3)).toBe('1.200');
  });
});
