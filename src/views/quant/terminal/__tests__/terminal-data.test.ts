import { describe, expect, it } from 'vitest';
import {
  accountTrade,
  accountStreamRetryDelay,
  exactCloseQuantity,
  exactIntegerId,
  liveTradePage,
  mergeAccountPosition,
  mergePositionSnapshots,
  mergePositionSymbolSnapshot,
  mergeTrades,
  parseBinanceAccountEvent,
  positionMetrics,
  aggregateLivePositionPnl,
  aggregateSnapshotPositionPnl,
  positionMaximumReturnRate,
  positionLadderMetrics,
  needsPositionLadderHydration,
  positionSnapshotKey,
  positionObservationPeak, positionObservationPeakKey, retainPositionObservationPeaks, seedPositionObservationPeaks,
  protectionPrices,
  replayProtectionSnapshot,
  createBalanceHydrator, createSnapshotFence, readTerminalPages, positionHydrationDue,
  protectionPriceLines,
  terminalMarketSubscriptions, resumeKlineLimit, mergeResumedKlines,
  slopeTelemetrySource,
  slopeBlockReasonLabel,
  slopeStatusPresentation, maCrossCandleOpen, maCrossWindow, maCrossReading, maCrossMovement, formatMaCrossRate,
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
describe('MA Cross live price difference', () => {
  it('uses exactly the preceding 59 closed bars and a contract price without look-ahead', () => {
    const open = Date.parse('2026-12-23T04:00:00Z');
    const history = Array.from({length: 60}, (_, i) => ({
      openTime: new Date(open - (59 - i) * 900000).toISOString(), closeTime: '',
      open: '100', high: '110', low: '90', close: '100', volume: '1', closed: i < 59
    }));
    expect(maCrossCandleOpen('15m', '2026-12-23T04:08:30Z')).toBe(open);
    const window = maCrossWindow(history, '15m', open)!;
    expect(window).toEqual({ candleOpen: open, fastClosedSum: '400', slowClosedSum: '5900' });
    expect(maCrossReading(window, '100')?.difference).toBe('0');
    expect(maCrossReading(window, '112')).toEqual({ma5:'102.4',ma60:'100.2',difference:'2.2',deviationRate:'2.195608782435'});
    expect(maCrossReading(window, '88')?.difference).toBe('-2.2');
    expect(maCrossWindow(history.filter((_, i) => i !== 20), '15m', open)).toBeUndefined();
    expect(maCrossWindow(history, '1h', open)).toBeUndefined();
    expect(maCrossWindow(history, '15m', open + 900000)).toBeUndefined();
  });

  it('normalizes price scales and distinguishes signed movement, convergence and crossing', () => {
    expect(formatMaCrossRate('0.25')).toBe('+0.25%');
    expect(formatMaCrossRate('-0.000001')).toBe('-0.00%');
    expect(formatMaCrossRate('0')).toBe('0.00%');
    expect(formatMaCrossRate('1.2')).toBe('+1.20%');
    expect(formatMaCrossRate('-0.835')).toBe('-0.84%');
    expect(formatMaCrossRate('0.000001')).toBe('+0.00%');
    expect(maCrossMovement('0.4','0.25')).toEqual({direction:'DOWN',label:'偏离率下降 · 两线收敛'});
    expect(maCrossMovement('-0.3','-0.08')).toEqual({direction:'UP',label:'偏离率上升 · 两线收敛'});
    expect(maCrossMovement('0.25','0.45')?.label).toBe('偏离率上升 · 两线发散');
    expect(maCrossMovement('-0.08','-0.3')?.label).toBe('偏离率下降 · 两线发散');
    expect(maCrossMovement('-0.08','0.01')?.label).toBe('偏离率上升 · 偏离率跨零');
    expect(maCrossMovement('0.08','0')?.label).toBe('偏离率下降 · 两线重合');
    expect(maCrossMovement('0.08','0.08')).toBeUndefined();
    expect(maCrossMovement(undefined,'0.08')).toBeUndefined();
    const window = { candleOpen:0, fastClosedSum:'400',slowClosedSum:'5900' };
    const scaled = {candleOpen:0,fastClosedSum:'0.4',slowClosedSum:'5.9'};
    expect(maCrossReading(window,'112')?.deviationRate).toBe(maCrossReading(scaled,'0.112')?.deviationRate);
  });
});

describe('realtime slope telemetry source and readiness', () => {
  it('distinguishes Runtime decision telemetry from read-only monitor telemetry', () => {
    expect(slopeTelemetrySource({ instanceId: '42' })).toBe('RUNTIME');
    expect(slopeTelemetrySource({ instanceId: null })).toBe('MONITOR');
    expect(slopeTelemetrySource({ dataSource: 'MONITOR', instanceId: '42' })).toBe('MONITOR');
  });

  it('distinguishes decision, monitor, fallback, waiting and unavailable icons with exact labels', () => {
    expect(slopeStatusPresentation({ dataSource: 'RUNTIME', status: 'CONNECTED' }, true, false)).toEqual({ kind: 'runtime', label: '策略决策' });
    expect(slopeStatusPresentation({ dataSource: 'MONITOR', status: 'CONNECTED' }, true, false)).toEqual({ kind: 'monitor', label: '只读监控' });
    expect(slopeStatusPresentation({ displaySource: 'MARK', status: 'CONNECTED' }, false, true)).toEqual({ kind: 'fallback', label: 'MARK行情展示 · 决策行情已过期' });
    expect(slopeStatusPresentation({ status: 'CONNECTING', slopeBlockReason: 'STREAM_CONNECTING' }, false, false)).toEqual({ kind: 'waiting', label: '等待数据 · 行情连接中' });
    expect(slopeStatusPresentation({ status: 'ERROR', slopeBlockReason: 'STREAM_ERROR' }, false, false)).toEqual({ kind: 'unavailable', label: '等待数据 · 行情流异常' });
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
  const ladder = { positionId: 'current-position', cycleKey: 'current-cycle', maximumReturnRate: '16.14', highestStep: 2, confirmedProtectionStep: 2, triggerPrice: '2.1' };
  const verified = { ...position, ladder };
  const history = {
    id: 'current-state', credentialId: 'account-1', positionId: ladder.positionId, positionCycleKey: ladder.cycleKey,
    symbol: 'PUMPUSDT', direction: 'LONG', entryPrice: '2', initialPositionQty: '100', initialMargin: '20',
    maximumReturnRate: '16.14', highestPriceSinceEntry: '2.2', lowestPriceSinceEntry: '1.9'
  };

  it('excludes a different position cycle even when account, side, symbol and entry price match', () => {
    expect(positionMaximumReturnRate(verified, 'account-1', [
      { ...history, positionId: 'old-position', positionCycleKey: 'old-cycle', maximumReturnRate: '22.15' },
      history
    ], '12')).toBe('16.14');
  });

  it('uses the verified MARK field and never merges the browser peak into a managed position', () => {
    expect(positionMaximumReturnRate({ ...verified, ladder: { ...ladder, markMaximumReturnRate: '16.14' } },
      'account-1', [{ ...history, maximumReturnRate: '22.15' }], '22.15')).toBe('16.14');
  });

  it('keeps legacy contract-price ladder separate from MARK and preserves precise text', () => {
    const oldPolicy = { ...ladder, maximumReturnRate: '100', markMaximumReturnRate: '1.000000000000000002' };
    expect(positionMaximumReturnRate({ ...position, ladder: oldPolicy }, 'account-1', [], '200')).toBe('1.000000000000000002');
    expect(positionLadderMetrics({ ...position, ladder: oldPolicy }).maximumReturnRate).toBe('100');
  });

  it('uses exact old-server history for the short side and rejects identity, account and side mismatches', () => {
    const short = { ...verified, side: 'SHORT', quantity: '-100' };
    expect(positionMaximumReturnRate(short, 'account-1', [
      { ...history, direction: 'SHORT', maximumReturnRate: '16.14' },
      { ...history, maximumReturnRate: '99' },
      { ...history, direction: 'SHORT', credentialId: 'other', maximumReturnRate: '99' },
      { ...history, direction: 'SHORT', positionId: 'other', maximumReturnRate: '99' },
      { ...history, direction: 'SHORT', positionCycleKey: 'other', maximumReturnRate: '99' }
    ], '105')).toBe('16.14');
  });

  it('does not guess an unknown verified MARK peak or reconstruct from price extrema', () => {
    expect(positionMaximumReturnRate({ ...verified, ladder: { ...ladder, markMaximumReturnRate: null } }, 'account-1', [history], '22.15')).toBeUndefined();
    expect(positionMaximumReturnRate(verified, 'account-1', [{ ...history, maximumReturnRate: undefined, highestPriceSinceEntry: '2.5' }], '7')).toBeUndefined();
  });

  it('unattributed positions show only the current observation and never same-price history', () => {
    expect(positionMaximumReturnRate(position, 'account-1', [history], '10')).toBe('10');
    expect(positionMaximumReturnRate(position, 'account-1', [history])).toBeUndefined();
    expect(positionMaximumReturnRate(position, 'account-1', [], '-2')).toBe('0');
  });

  it('keeps an initial valid snapshot before any live MARK, including a negative return', () => {
    expect(positionObservationPeak('3.25')).toBe('3.25');
    expect(positionObservationPeak('-2')).toBe('-2');
    expect(positionObservationPeak('bad')).toBeUndefined();
    expect(positionObservationPeak('bad', '4.2')).toBe('4.2');
    expect(positionObservationPeak('4.000000000000000002', '4.000000000000000001')).toBe('4.000000000000000002');
    expect(positionObservationPeak('3.25', '8.1')).toBe('8.1');
  });

  it('retains the first valid snapshot through a lower subsequent MARK and advances only on a new peak', () => {
    const initial = { ...position, unrealizedPnl: '3.25', margin: '100', ladder: null };
    const key = positionObservationPeakKey('account-1', initial)!;
    const seeded = seedPositionObservationPeaks(new Map(), 'account-1', [initial]);
    expect(seeded.get(key)).toBe('3.25');
    const lower = positionObservationPeak('2', seeded.get(key));
    expect(lower).toBe('3.25');
    expect(positionObservationPeak('4', lower)).toBe('4');
    expect(seedPositionObservationPeaks(new Map([[key, '4']]), 'account-1', [initial]).get(key)).toBe('4');
    expect(seedPositionObservationPeaks(new Map(), 'account-1', [verified]).size).toBe(0);
  });

  it('prunes observations on flat, account switch, quantity change and verified ownership', () => {
    const k = positionObservationPeakKey('account-1', position)!;
    const peaks = new Map([[k, '22.15']]);
    expect(retainPositionObservationPeaks(peaks, 'account-1', [position]).get(k)).toBe('22.15');
    expect(retainPositionObservationPeaks(peaks, 'account-1', []).size).toBe(0);
    expect(retainPositionObservationPeaks(peaks, 'account-2', [position]).size).toBe(0);
    expect(retainPositionObservationPeaks(peaks, 'account-1', [{ ...position, quantity: '1' }]).size).toBe(0);
    expect(retainPositionObservationPeaks(peaks, 'account-1', [verified]).size).toBe(0);
    expect(positionObservationPeakKey('account-1', verified)).toBeUndefined();
  });
});

describe('authoritative terminal position ladder', () => {
  const ladder = {
    positionId: '2134631744014426116',
    cycleKey: 'current-cycle',
    maximumReturnRate: '18.5000',
    highestStep: 2,
    confirmedProtectionStep: 1,
    triggerPrice: '2.1000'
  };

  it('shows all four backend values and preserves decimal text', () => {
    expect(positionLadderMetrics({ ...position, ladder })).toEqual({
      maximumReturnRate: '18.5000', highestStep: 2, confirmedProtectionStep: 1, triggerPrice: '2.1000'
    });
  });

  it('does not fabricate a trigger or a peak before confirmation and preserves step zero', () => {
    expect(positionLadderMetrics({ ...position, ladder: { ...ladder, maximumReturnRate: null,
      highestStep: 0, confirmedProtectionStep: 0, triggerPrice: null } })).toEqual({
      maximumReturnRate: undefined, highestStep: 0, confirmedProtectionStep: 0, triggerPrice: undefined
    });
    expect(positionLadderMetrics({ ...position, ladder: null })).toEqual({});
  });

  it('requests one fresh projection when event replay hid a valid ladder, without attaching the old cycle', () => {
    const verified = { ...position, ladder };
    const key = positionSnapshotKey(position.symbol, position.side);
    const changes = new Map([[key, { revision: 2, row: { ...position, ladder: null } }]]);
    const replayed = mergePositionSnapshots([verified], changes, 1);

    expect(replayed[0].ladder).toBeNull();
    expect(needsPositionLadderHydration([verified], replayed)).toBe(true);
    expect(needsPositionLadderHydration([verified], [{ ...replayed[0], quantity: '0.5' }])).toBe(false);
    expect(needsPositionLadderHydration([verified], [{ ...replayed[0], side: 'SHORT' }])).toBe(false);
    expect(needsPositionLadderHydration([{ ...verified, ladder: null }], replayed)).toBe(false);
    expect(needsPositionLadderHydration([verified], [])).toBe(false);

    const fresh = { ...verified, ladder: { ...ladder, cycleKey: 'reopened-cycle' } };
    const refreshed = mergePositionSnapshots([fresh], changes, 2);
    expect(refreshed[0].ladder?.cycleKey).toBe('reopened-cycle');
    expect(needsPositionLadderHydration([fresh], refreshed)).toBe(false);
  });

  it('does not inherit verified identity from an identical plain SSE snapshot', () => {
    const withLadder = { ...position, ladder };
    expect(mergePositionSnapshots([{ ...position, entryPrice: '2.0000' }], new Map(), 1)[0].ladder).toBeUndefined();
    expect(mergeAccountPosition(withLadder, { pa: '1' }).ladder).toBeNull();
    const reopened = new Map([[positionSnapshotKey(position.symbol, position.side), { revision: 2, row: position }]]);
    expect(mergePositionSnapshots([withLadder], reopened, 1)[0].ladder).toBeNull();
  });
});

describe('independent position and balance hydration', () => {
  it('does not wait for a slow balance, deduplicates it, and ignores a reply after account switch', async () => {
    const lane = createBalanceHydrator(5000);
    const updates: string[] = [];
    let release!: (v: string) => void;
    const slow = new Promise<string>(r => { release = r; });
    lane.read(() => slow, () => true, value => updates.push(value), 1000);
    lane.read(() => { throw Error('duplicate'); }, () => true, () => {}, 9000);
    await Promise.resolve('positions:step2').then(v => updates.push(v));
    expect(updates).toEqual(['positions:step2']);
    lane.reset();
    lane.read(() => Promise.resolve('new account'), () => true, v => updates.push(v), 9050);
    release('old account');
    await Promise.resolve(); await Promise.resolve();
    expect(updates).toEqual(['positions:step2', 'new account']);
    expect(positionHydrationDue(false, 10000, 9900, 9850, 5000)).toBe(14900);
    expect(positionHydrationDue(true, 10000, 9900, 9850, 5000)).toBe(10850);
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
  it('preserves Binance decimal JSON tokens before parsing account and order events', () => {
    const raw = parseBinanceAccountEvent(
      '{"e":"ACCOUNT_UPDATE","a":{"B":[{"a":"USDT","wb":12.340000000000000001,"cw":12.340000000000000002,"bc":0.0000000000000000000000003}],"P":[{"s":"BTCUSDT","pa":-0.000000000000000000123456789,"ep":9007199254740993.123456789,"up":0.0000000000000000000000001,"iw":12.340000000000000001}]}}'
    );
    const balance = (raw.a?.B || [])[0]!;
    const position = (raw.a?.P || [])[0]!;
    expect(balance.wb).toBe('12.340000000000000001');
    expect(balance.cw).toBe('12.340000000000000002');
    expect(balance.bc).toBe('0.0000000000000000000000003');
    expect(position.pa).toBe('-0.000000000000000000123456789');
    expect(position.ep).toBe('9007199254740993.123456789');
    expect(position.up).toBe('0.0000000000000000000000001');
    expect(position.iw).toBe('12.340000000000000001');
  });

  it('fails closed on unsafe JavaScript numeric IDs that are already rounded', () => {
    expect(exactIntegerId(Number('9007199254740993'))).toBeUndefined();
    expect(exactIntegerId('9007199254740993')).toBe('9007199254740993');
    expect(exactIntegerId(-1)).toBeUndefined();
  });
  it('deduplicates distinct high-ID fills without collision', () => {
    const raw = parseBinanceAccountEvent(
      '{"e":"ORDER_TRADE_UPDATE","o":{"s":"BTCUSDT","S":"BUY","x":"TRADE","i":9007199254740993,"t":9007199254740995,"l":"1","L":"2","Y":0.000000000000000000123456789,"Q":9007199254740993.123456789,"a":12.340000000000000001,"AP":2.000000000000000001,"T":1000}}'
    );
    const first = accountTrade(raw.o as Record<string, unknown>, 'credential', () => '2026-10-14 00:00:00')!;
    expect(first.exchangeTradeId).toBe('9007199254740995');
    expect(raw.o?.Y).toBe('0.000000000000000000123456789');
    expect(raw.o?.Q).toBe('9007199254740993.123456789');
    expect(raw.o?.a).toBe('12.340000000000000001');
    expect(raw.o?.AP).toBe('2.000000000000000001');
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
  it('does not calculate snapshot PnL when any open position lacks a valid exchange PnL', () => {
    expect(aggregateSnapshotPositionPnl([{ ...position, unrealizedPnl: '' }])).toBeUndefined();
    expect(aggregateSnapshotPositionPnl([{ ...position, quantity: '' }])).toBeUndefined();
  });
  it('sums snapshot PnL without losing decimal precision', () => {
    const first = { ...position, quantity: '1', unrealizedPnl: '0.100000000000000001' };
    const second = { ...position, symbol: 'ETHUSDT', quantity: '1', unrealizedPnl: '0.200000000000000002' };
    expect(aggregateSnapshotPositionPnl([first, second])).toBe('0.300000000000000003');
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
  it('sums live mark PnL without losing sub-cent precision', () => {
    const first = { ...position, quantity: '1', entryPrice: '1', markPrice: '1' };
    const second = { ...position, symbol: 'ETHUSDT', quantity: '1', entryPrice: '1', markPrice: '1' };
    const marks = new Map([
      ['PUMPUSDT', { price: '1.000000000000000001', receivedAt: 10000 }],
      ['ETHUSDT', { price: '1.000000000000000002', receivedAt: 10000 }]
    ]);
    expect(aggregateLivePositionPnl([first, second], marks, 10000)).toBe('0.000000000000000003');
  });
  it('returns zero only for a verified empty position list', () => {
    expect(aggregateLivePositionPnl([], new Map(), 10000)).toBe('0');
  });
  it('values a negative BOTH position as short', () => {
    const result = positionMetrics({ ...position, side: 'BOTH', quantity: '-100' }, '1.98');
    expect(result.unrealizedPnl).toBe('2');
    expect(result.returnRate).toBe('10.101010101010101010101');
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
  it('uses last fill quantity and price and deduplicates replay', () => {
    const trade = accountTrade(fill, 'account', () => '2026-10-09 12:00:00')!;
    expect(trade.quantity).toBe('2');
    expect(trade.price).toBe('3');
    expect(mergeTrades([trade], [trade])).toHaveLength(1);
  });
  it('ignores non-trade order updates', () => {
    expect(accountTrade({ ...fill, x: 'NEW' }, 'account', String)).toBeUndefined();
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

  it('rejects a stale nonzero snapshot even if its request started after the confirmed close', () => {
    const closedAt = Date.parse('2026-12-22T15:16:38.063Z');
    const changed = new Map([['PUMPUSDT:LONG', { revision: 2, exchangeTime: closedAt }]]);
    const stale = { ...position, updateTime: '2026-12-22T15:16:30Z' };
    const opposite = { ...stale, side: 'SHORT', quantity: '-5' };
    expect(mergePositionSnapshots([stale, opposite], changed, 2)).toEqual([opposite]);
    expect(mergePositionSymbolSnapshot([], [stale, opposite], 'PUMPUSDT', changed, 2)).toEqual([opposite]);
    expect(mergePositionSnapshots([{ ...stale, updateTime: closedAt }], changed, 3)).toEqual([]);
  });

  it('accepts a real reopening with a strictly newer exchange update time, including the same entry price', () => {
    const closedAt = Date.parse('2026-12-22T15:16:38.063Z');
    const changed = new Map([['PUMPUSDT:LONG', { revision: 2, exchangeTime: closedAt }]]);
    const reopened = { ...position, updateTime: '2026-12-22T15:17:41Z' };
    expect(mergePositionSnapshots([reopened], changed, 1)).toEqual([reopened]);
    expect(mergePositionSnapshots([reopened], changed, 2)).toEqual([reopened]);
  });

  it('retains revision semantics if a snapshot or event has no reliable exchange timestamp', () => {
    const changed = new Map([['PUMPUSDT:LONG', { revision: 2, exchangeTime: 1797952598063 }]]);
    expect(mergePositionSnapshots([position], changed, 1)).toEqual([]);
    expect(mergePositionSnapshots([position], changed, 2)).toEqual([position]);
    expect(mergePositionSnapshots([{ ...position, updateTime: 0 }], changed, 2)).toHaveLength(1);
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
  purpose: 'STOP_LOSS' as const,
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
      { ...protection, algoId: '125', status: 'CANCELED', triggerPrice: '1.7' }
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
  it('classifies verified ladder drawdown protection under strategy take profit, not hard stop', () => {
    const ladder = {
      ...protection,
      algoId: '301',
      type: 'STOP_MARKET',
      purpose: 'LADDER_TAKE_PROFIT' as const,
      triggerPrice: '2.1',
      status: ' new '
    };
    expect(protectionPrices(position, [
      protection, ladder, { ...ladder, algoId: '302', positionSide: 'SHORT' },
      { ...ladder, algoId: '303', triggerPrice: '2.10' },
      { ...ladder, algoId: '304', status: 'TRIGGERED', triggerPrice: '9' }
    ])).toEqual({ takeProfit: ['2.1'], stopLoss: ['1.8'] });
  });

  it('does not reclassify a manual stop based only on its client order prefix', () => {
    expect(protectionPrices(position, [{ ...protection, clientAlgoId: 'QSTEP_manual', purpose: null, triggerPrice: '2.1' }]))
      .toEqual({ takeProfit: [], stopLoss: [], unclassified: ['2.1'] });
    expect(protectionPrices({ ...position, quantity: '0' }, [protection]))
      .toEqual({ takeProfit: [], stopLoss: [] });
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
  it('keeps a new raw STOP unclassified until exact exchange and intent identity matches', () => {
    const raw = { s: protection.symbol, aid: protection.algoId, caid: protection.clientAlgoId,
      ps: protection.positionSide, S: protection.side, o: 'STOP_MARKET', X: 'NEW', q: '100', tp: '1.82' };
    const [event] = updateProtectionOrders([], raw, 1000);
    expect(protectionPrices(position, [event])).toEqual({ takeProfit: [], stopLoss: [], unclassified: ['1.82'] });
    const key = event.symbol + ':' + event.algoId;
    const verified = { ...protection, purpose: 'LADDER_TAKE_PROFIT' as const };
    const changes = new Map([[key, { row: event, revision: 2 }]]);
    const [merged] = replayProtectionSnapshot([verified], changes, 1);
    expect(protectionPrices(position, [merged])).toEqual({ takeProfit: ['1.82'], stopLoss: [] });
    const [foreign] = replayProtectionSnapshot([{ ...verified, clientAlgoId: 'other' }], changes, 1);
    expect(foreign.purpose).toBeUndefined();
    const [differentSide] = replayProtectionSnapshot([{ ...verified, positionSide: 'SHORT' }], changes, 1);
    expect(differentSide.purpose).toBeUndefined();
    expect(replayProtectionSnapshot([verified], new Map([[key, { revision: 2 }]]), 1)).toEqual([]);
    const [changedId] = updateProtectionOrders([verified], { ...raw, caid: 'different' }, 1000);
    expect(changedId.purpose).toBeUndefined();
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

describe('incremental cached terminal resume', () => {
  const bar = (openTime: string, close: string, closed = false) => ({
    openTime, closeTime: openTime, open: '1', high: '2', low: '1', close, volume: '1', closed
  });
  it('uses a short catch-up window, capped at full history for a long absence', () => {
    const open = '2026-12-22T14:00:00Z';
    expect(resumeKlineLimit('1m', open, Date.parse(open) + 120000)).toBe(4);
    expect(resumeKlineLimit('15m', open, Date.parse(open) + 1000)).toBe(2);
    expect(resumeKlineLimit('1m', open, Date.parse(open) + 999999999)).toBe(1000);
    expect(resumeKlineLimit('1m', undefined, Date.now())).toBe(1000);
  });
  it('fills a gap without discarding older bars or overwriting a newer live bar', () => {
    const first = bar('2026-12-22T14:00:00Z', '1', true);
    const old = bar('2026-12-22T14:01:00Z', '1');
    const live = bar('2026-12-22T14:01:00Z', '3');
    const next = bar('2026-12-22T14:02:00Z', '4');
    const before = new Map([first, old].map(row => [Date.parse(row.openTime), row]));
    expect(mergeResumedKlines([first, live], before, [old, next])).toEqual([first, live, next]);
  });
});


it('fences only accepted newer snapshots and invalidated lifecycle reads', () => {
  const fence = createSnapshotFence();
  const before = fence.version();
  const old = fence.begin(), newer = fence.begin();
  expect(fence.eligible(old)).toBe(true); // later request may fail
  expect(fence.accept(newer)).toBe(true);
  expect(fence.version()).not.toBe(before);
  expect(fence.accept(old)).toBe(false);
  expect(fence.eligible(old)).toBe(false);
  const disconnected = fence.begin(); fence.invalidate();
  expect(fence.accept(disconnected)).toBe(false);
  expect(fence.accept(fence.begin())).toBe(true);
});


describe('terminal complete paginated views', () => {
  it('requests one page for ordinary accounts and every required page for larger accounts', async () => {
    const calls: number[] = [];
    const small = await readTerminalPages(async page => { calls.push(page); return { data: { total: 2, rows: [{ id: '1' }, { id: '2' }] }}; });
    expect(small).toHaveLength(2); expect(calls).toEqual([1]);
    calls.length = 0;
    const rows = await readTerminalPages(async page => { calls.push(page); return { data: { total: 201, rows: Array.from({length: page === 3 ? 1 : 100}, (_, i) => ({id: String((page - 1) * 100 + i + 1)})) }}; });
    expect(rows).toHaveLength(201); expect(calls).toEqual([1, 2, 3]);
  });
  it('deduplicates shifting rows and stops an old generation before another request', async () => {
    const controller = new AbortController();
    let read = 0;
    await expect(readTerminalPages(async page => {
      read++; controller.abort(); return { data: { total: 120, rows: [{id: '1'}] }};
    }, controller.signal)).rejects.toThrow();
    expect(read).toBe(1);
    const rows = await readTerminalPages(async page => ({data: {total: 101, rows: page === 1 ? Array.from({length: 100}, (_, i) => ({id: String(i)})) : [{id: '99'}, {id: '100'}] }}));
    expect(new Set(rows.map(row => row.id)).size).toBe(101);
  });
});
