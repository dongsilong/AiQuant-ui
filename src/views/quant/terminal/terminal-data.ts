import type {
  OrderSnapshot, KlineSnapshot,
  PositionSnapshot,
  ProtectionOrderSnapshot,
  StrategyPositionStateVO,
  TradeRecord
} from '@/api/quant/types';

import { addDecimal, compareDecimal, divideDecimal, multiplyDecimal } from '../components/ledger-display';
import { parseQuantTime } from '@/utils/quant-time';

type RawFields = Record<string, unknown>;

export type MaCrossWindow = { candleOpen: number; fastClosedSum: string; slowClosedSum: string };
export type MaCrossReading = { ma5: string; ma60: string; difference: string; deviationRate: string };
export type MaCrossMovement = { direction: 'UP' | 'DOWN'; label: string };

function maCrossPeriodMs(interval: string): number {
  return interval === '15m' ? 900000 : interval === '1h' ? 3600000 : 0;
}

export function maCrossCandleOpen(interval: string, eventTime: unknown): number | undefined {
  const time = parseQuantTime(eventTime)?.getTime();
  const period = maCrossPeriodMs(interval);
  return time === undefined || !period ? undefined : Math.floor(time / period) * period;
}

/** Both averages include the live contract price; require exactly the preceding contiguous closed candles. */
export function maCrossWindow(history: KlineSnapshot[], interval: string, candleOpen: number): MaCrossWindow | undefined {
  const period = maCrossPeriodMs(interval);
  if (!period || !Number.isFinite(candleOpen) || candleOpen % period !== 0) return undefined;
  const closed = new Map<number, string>();
  for (const bar of history) {
    const open = parseQuantTime(bar.openTime)?.getTime();
    if (bar.closed && open !== undefined && open < candleOpen && compareDecimal(bar.close, '0') === 1) closed.set(open, bar.close);
  }
  let fastClosedSum = '0', slowClosedSum = '0';
  for (let offset = 1; offset <= 59; offset++) {
    const price = closed.get(candleOpen - offset * period);
    if (price === undefined) return undefined;
    slowClosedSum = addDecimal(slowClosedSum, price)!;
    if (offset <= 4) fastClosedSum = addDecimal(fastClosedSum, price)!;
  }
  return { candleOpen, fastClosedSum, slowClosedSum };
}

export function maCrossReading(window: MaCrossWindow, price: string): MaCrossReading | undefined {
  if (compareDecimal(price, '0') !== 1) return undefined;
  const fast = addDecimal(window.fastClosedSum, price)!;
  const slow = addDecimal(window.slowClosedSum, price)!;
  // Same exact cross comparison as backend: (12 * fast - slow) / 60.
  const numerator = addDecimal(multiplyDecimal(fast, '12'), multiplyDecimal(slow, '-1'))!;
  const digits = Math.max(6, (numerator.split('.')[1]?.length ?? 0) + 3);
  return { ma5: divideDecimal(fast, '5', digits)!, ma60: divideDecimal(slow, '60', digits)!,
    difference: divideDecimal(numerator, '60', digits)!,
    // (MA5 - MA60) / MA60 * 100; the common divisor of 60 cancels.
    deviationRate: divideDecimal(multiplyDecimal(numerator, '100'), slow, 12)! };
}

export function formatMaCrossRate(value: string | undefined): string {
  if (value === undefined) return '-';
  const sign = compareDecimal(value, '0');
  const rounded = divideDecimal(value.replace(/^-/, ''), '1', 2);
  if (sign === undefined || rounded === undefined) return '-';
  const [integer, fraction = ''] = rounded.split('.');
  return (sign === 1 ? '+' : sign === -1 ? '-' : '') + integer + '.' + fraction.padEnd(2, '0') + '%';
}

export function maCrossMovement(previous: string | undefined, current: string): MaCrossMovement | undefined {
  if (previous === undefined) return undefined;
  const change = compareDecimal(current, previous);
  if (change !== 1 && change !== -1) return undefined;
  const direction = change === 1 ? 'UP' : 'DOWN';
  const previousSign = compareDecimal(previous, '0');
  const currentSign = compareDecimal(current, '0');
  const distance = compareDecimal(current.replace(/^-/, ''), previous.replace(/^-/, ''));
  const label = (direction === 'UP' ? '偏离率上升' : '偏离率下降') + ' · ' +
    (currentSign === 0 ? '两线重合' : previousSign !== 0 && previousSign !== currentSign ? '偏离率跨零' :
      distance === -1 ? '两线收敛' : distance === 1 ? '两线发散' : '距离不变');
  return { direction, label };
}

/** Order overlapping reads by their start time. A failed newer read does not erase a usable older fact. */
export function createSnapshotFence() {
  let issued = 0;
  let accepted = 0;
  return {
    begin: () => ++issued,
    version: () => accepted,
    eligible: (token: number) => token > accepted,
    accept(token: number) {
      if (token <= accepted) return false;
      accepted = token;
      return true;
    },
    invalidate() { accepted = ++issued; }
  };
}

/** Keep the common one-page path; collect all advertised pages only for larger read-only views. */
export async function readTerminalPages<T extends { id: string | number }>(
  load: (page: number) => Promise<{ data?: { rows?: T[]; total?: number | string } }>, signal?: AbortSignal
): Promise<T[]> {
  signal?.throwIfAborted();
  const first = (await load(1)).data;
  signal?.throwIfAborted();
  const rows = first?.rows ?? [];
  const total = Number(first?.total);
  if (!Number.isSafeInteger(total) || total <= rows.length || !rows.length) return rows;
  const merged = new Map(rows.map(row => [String(row.id), row]));
  // Freeze the original page count; normal live changes are handled by the next refresh, not an endless scan.
  for (let page = 2; page <= Math.ceil(total / 100); page++) {
    signal?.throwIfAborted();
    const next = (await load(page)).data?.rows ?? [];
    signal?.throwIfAborted();
    if (!next.length) break;
    next.forEach(row => merged.set(String(row.id), row));
  }
  return [...merged.values()];
}

/** A balance read must not hold up a position/lifecycle refresh or duplicate an in-flight account read. */
export function createBalanceHydrator(minIntervalMs: number) {
  let active: object | undefined;
  let lastStarted = -Infinity;
  return {
    reset() { active = undefined; lastStarted = -Infinity; },
    read<T>(load: () => Promise<T>, current: () => boolean, apply: (value: T) => void, now: number) {
      if (active || now - lastStarted < minIntervalMs) return;
      const token = {};
      active = token;
      lastStarted = now;
      void load().then(value => {
        if (active === token && current()) apply(value);
      }).catch(() => undefined).finally(() => { if (active === token) active = undefined; });
    }
  };
}

export function positionHydrationDue(urgent: boolean, now: number, normalStart: number, urgentStart: number,
                                     normalInterval: number): number {
  return urgent ? Math.max(now + 100, urgentStart + 1000) : Math.max(now + 250, normalStart + normalInterval);
}

/** Calculate bounded retry delay for account SSE reconnects. */
export function accountStreamRetryDelay(retryCount: number, leaseNotOwned = false): number {
  const baseDelay = leaseNotOwned ? 5000 : 3000;
  const exponent = Math.min(4, Math.max(0, Math.floor(retryCount)));
  return Math.min(baseDelay * 2 ** exponent, 30000);
}

/** Fetch only the bars that may have changed while the cached page was inactive. */
export function resumeKlineLimit(interval: string, lastOpen: string | undefined, now: number): number {
  const match = /^(\d+)([smhdw])$/.exec(interval);
  const unitMs: Record<string, number> = { s: 1000, m: 60000, h: 3600000, d: 86400000, w: 604800000 };
  const open = lastOpen ? Date.parse(lastOpen) : NaN;
  const duration = match ? Number(match[1]) * unitMs[match[2]] : 0;
  if (!Number.isFinite(open) || !Number.isFinite(now) || !duration) return 1000;
  return Math.min(1000, Math.max(2, Math.floor((now - open) / duration) + 2));
}

/** Keep live events received after the REST read started, deduplicate timestamps, and retain cached history. */
export function mergeResumedKlines(
  current: readonly KlineSnapshot[], before: ReadonlyMap<number, KlineSnapshot>, incoming: readonly KlineSnapshot[]
): KlineSnapshot[] {
  const rows = new Map<number, KlineSnapshot>();
  for (const row of current) {
    const key = Date.parse(row.openTime);
    if (Number.isFinite(key)) rows.set(key, row);
  }
  for (const row of incoming) {
    const key = Date.parse(row.openTime);
    if (!Number.isFinite(key)) continue;
    const live = rows.get(key);
    if (!live || live === before.get(key) || (row.closed && !live.closed)) rows.set(key, row);
  }
  // oxlint-disable-next-line unicorn/no-array-sort -- 仅排序新建临时数组，兼容旧版浏览器
  return [...rows.entries()].sort(([a], [b]) => a - b).slice(-1000).map(([, row]) => row);
}

/** Build a de-duplicated market subscription list for the chart and open positions. */
export function terminalMarketSubscriptions(
  chart: { symbol: string; interval: string },
  positions: ReadonlyArray<{ symbol: string; quantity: string }>
): Array<{ symbol: string; interval: string }> {
  const subscriptions = new Map<string, { symbol: string; interval: string }>();
  const add = (symbol: string, interval: string) => {
    const normalized = symbol.trim().toUpperCase();
    if (normalized) subscriptions.set(`${normalized}:${interval}`, { symbol: normalized, interval });
  };
  add(chart.symbol, chart.interval);
  positions.forEach(position => {
    const quantity = compareDecimal(position.quantity, '0');
    if (quantity === undefined || quantity === 0) return;
    const normalized = position.symbol.trim().toUpperCase();
    add(normalized, normalized === chart.symbol.trim().toUpperCase() ? chart.interval : '1m');
  });
  return [...subscriptions.values()];
}

export type SlopeTelemetrySource = 'RUNTIME' | 'MONITOR';

export function slopeTelemetrySource(event: { dataSource?: unknown; instanceId?: unknown }): SlopeTelemetrySource {
  if (event.dataSource === 'RUNTIME' || event.dataSource === 'MONITOR') return event.dataSource;
  return event.instanceId === undefined || event.instanceId === null ? 'MONITOR' : 'RUNTIME';
}

export function slopeBlockReasonLabel(reason: unknown): string {
  const labels: Record<string, string> = {
    WAITING_FOR_RUNTIME_EVENT: '等待策略行情',
    WAITING_FOR_LIVE_MARKET_EVENT: '等待实时行情',
    RUNTIME_LEASE_NOT_READY: '策略运行租约未就绪',
    REPLAY_EVENT: '行情恢复回放中',
    MONITOR_WAITING_FOR_EVENT: '等待监控行情',
    WAITING_FOR_MARKET: '等待行情',
    CURRENT_PRICE_MISSING: '当前价缺失',
    REFERENCE_KLINE_MISSING: '参考K线不足',
    SLOPE_INPUT_INVALID: '斜率输入无效',
    DECISION_CONTEXT_MISSING: '决策上下文缺失',
    EVENT_TIME_MISSING: '行情时间缺失',
    RECEIVED_AT_MISSING: '接收时间缺失',
    CLOCK_TIME_MISSING: '时钟信息缺失',
    EXCHANGE_EVENT_STALE: '交易所行情已过期',
    EXCHANGE_TIME_FUTURE: '行情时间超前',
    LOCAL_RECEIVE_STALE: '本地行情处理延迟',
    STALE_EVENT: '行情已过期',
    STREAM_CONNECTING: '行情连接中',
    STREAM_CONNECTING_OR_RECOVERING: '行情连接或恢复中',
    STREAM_READINESS_NOT_CONFIRMED: '行情就绪未确认',
    STREAM_DISCONNECTED: '行情连接断开',
    STREAM_ERROR: '行情流异常',
    STREAM_TERMINAL_ERROR: '行情流终止异常',
    RUNTIME_HEALTH_NOT_RESTORED: 'Runtime行情健康未恢复',
    MARKET_UNREADY: '行情尚未就绪',
    STRATEGY_STATE_REFRESH_REQUIRED: '策略状态正在刷新',
    SUBSCRIPTION_FAILED: '行情订阅失败',
    MONITOR_EVENT_ERROR: '监控事件处理异常',
    SLOPE_NOT_READY: '斜率未就绪'
  };
  return typeof reason === 'string' && labels[reason] ? labels[reason] : '数据暂不可用';
}

/** Presentation only: preserve decision/display source and reason in the icon tooltip. */
export function slopeStatusPresentation(
  row: { dataSource?: SlopeTelemetrySource; displaySource?: 'MARK' | 'TRADE_KLINE'; slopeBlockReason?: string; status: string },
  decisionFresh: boolean,
  fallbackFresh: boolean
) {
  const source = row.dataSource === 'RUNTIME' ? '策略决策' : row.dataSource === 'MONITOR' ? '只读监控' : '等待数据';
  if (decisionFresh) {
    return { kind: row.dataSource === 'RUNTIME' ? 'runtime' : row.dataSource === 'MONITOR' ? 'monitor' : 'waiting', label: source } as const;
  }
  if (fallbackFresh) {
    const display = row.displaySource === 'MARK' ? 'MARK行情展示' : '行情展示';
    return { kind: 'fallback', label: `${display} · 决策行情已过期` } as const;
  }
  const reason = row.slopeBlockReason || 'WAITING_FOR_MARKET';
  const unavailable = row.status === 'ERROR' || row.status === 'DISCONNECTED';
  return { kind: unavailable ? 'unavailable' : 'waiting', label: `${source} · ${slopeBlockReasonLabel(reason)}` } as const;
}

function numeric(value: unknown): number | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
}

export function exactIntegerId(value: unknown): string | undefined {
  if (typeof value === 'string') return /^\d+$/.test(value) ? value : undefined;
  if (typeof value === 'bigint') return value >= 0n ? value.toString() : undefined;
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? String(value) : undefined;
}

/**
 * Binance private stream sends order/trade/algo IDs as numeric JSON tokens.
 * Quote these specific fields BEFORE JSON.parse to avoid IEEE-754 rounding.
 * This parser must only be used for trusted Binance user-data event envelopes.
 */
type BinanceAccountEvent = {
  e?: string;
  E?: unknown;
  T?: unknown;
  a?: { B?: RawFields[]; P?: RawFields[] };
  o?: RawFields;
};

export function parseBinanceAccountEvent(rawJson: string): BinanceAccountEvent {
  const exactDecimals = rawJson.replace(/("(?:p|q|ap|sp|rp|n|l|L|z|Z|pa|ep|up|iw|cr|b|a|wb|cw|bc|Y|Q|AP)"\s*:\s*)(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)(?=\s*[,}])/g, '$1"$2"');
  const exactNumbers = exactDecimals.replace(/("(?:i|t|aid)"\s*:\s*)(\d+)(?=\s*[,}])/g, '$1"$2"');
  return JSON.parse(exactNumbers) as BinanceAccountEvent;
}

/** Preserve the exact exchange decimal quantity when submitting a close command. */
export function exactCloseQuantity(value: string): string | undefined {
  const signed = value.trim();
  if (!/^-?\d+(?:\.\d+)?$/.test(signed)) return undefined;
  const positive = signed.startsWith('-') ? signed.slice(1) : signed;
  return /[1-9]/.test(positive) ? positive : undefined;
}

function matchesPositionEntryPrice(positionEntry: string, historicalEntry: string | number | undefined): boolean {
  if (compareDecimal(positionEntry, '0') !== 1 || compareDecimal(historicalEntry, '0') === undefined) return false;
  const scaledTolerance = multiplyDecimal(positionEntry, '0.000001');
  const tolerance = scaledTolerance && compareDecimal(scaledTolerance, '0.00000001') === 1
    ? scaledTolerance
    : '0.00000001';
  const difference = addDecimal(String(historicalEntry), `-${positionEntry}`);
  if (difference === undefined) return false;
  const absoluteDifference = difference.startsWith('-') ? difference.slice(1) : difference;
  const comparison = compareDecimal(absoluteDifference, tolerance);
  return comparison !== undefined && comparison <= 0;
}

export function positionMetrics(item: PositionSnapshot, liveMark?: number | string) {
  const liveMarkText = liveMark === undefined ? undefined : String(liveMark);
  const freshMark = liveMarkText !== undefined && compareDecimal(liveMarkText, '0') === 1;
  const markText = freshMark ? liveMarkText : item.markPrice;
  const validMark = compareDecimal(markText, '0') === 1;
  const quantitySign = compareDecimal(item.quantity, '0');
  const quantityText = item.quantity.startsWith('-') ? item.quantity.slice(1) : item.quantity;
  const short = item.side === 'SHORT' || quantitySign === -1;
  const priceDelta = short
    ? addDecimal(item.entryPrice, `-${markText}`)
    : addDecimal(markText, `-${item.entryPrice}`);
  const calculatedText =
    validMark && compareDecimal(item.entryPrice, '0') === 1 && quantitySign !== undefined
      ? multiplyDecimal(priceDelta, quantityText)
      : undefined;
  const pnlText = freshMark ? calculatedText : (compareDecimal(item.unrealizedPnl, item.unrealizedPnl) === 0 ? item.unrealizedPnl : calculatedText);
  const notionalText = validMark && quantitySign !== undefined
    ? multiplyDecimal(quantityText, markText)
    : undefined;
  const marginText =
    freshMark && item.leverage && item.leverage > 0 && notionalText !== undefined
      ? divideDecimal(notionalText, String(item.leverage))
      : item.margin;
  return {
    ...item,
    markPrice: validMark ? markText : undefined,
    unrealizedPnl: pnlText,
    notional: notionalText,
    returnRate:
      pnlText !== undefined && compareDecimal(marginText, '0') === 1
        ? multiplyDecimal(divideDecimal(pnlText, marginText), '100')
        : undefined
  };
}

/** Sum exchange-snapshot PnL as a display fallback when fresh mark samples are unavailable. */
export function aggregateSnapshotPositionPnl(positions: ReadonlyArray<PositionSnapshot>): string | undefined {
  let total = '0';
  for (const position of positions) {
    const quantity = compareDecimal(position.quantity, '0');
    if (quantity === undefined) return undefined;
    if (quantity === 0) continue;
    if (compareDecimal(position.unrealizedPnl, position.unrealizedPnl) === undefined) return undefined;
    total = addDecimal(total, position.unrealizedPnl)!;
  }
  return total;
}

/** Sum unrealized PnL only when every open position has a fresh mark-price sample. */
export function aggregateLivePositionPnl(
  positions: ReadonlyArray<PositionSnapshot>,
  marks: ReadonlyMap<string, { price: string; receivedAt: number }>,
  now: number,
  maxAgeMs = 3000
): string | undefined {
  let total = '0';
  for (const position of positions) {
    const quantity = compareDecimal(position.quantity, '0');
    if (quantity === undefined) return undefined;
    if (quantity === 0) continue;
    const mark = marks.get(position.symbol.toUpperCase());
    if (!mark || compareDecimal(mark.price, '0') !== 1 || mark.receivedAt > now || now - mark.receivedAt > maxAgeMs) return undefined;
    const quantityText = position.quantity.startsWith('-') ? position.quantity.slice(1) : position.quantity;
    const short = position.side === 'SHORT' || quantity === -1;
    const priceDelta = short
      ? addDecimal(position.entryPrice, `-${mark.price}`)
      : addDecimal(mark.price, `-${position.entryPrice}`);
    const pnl = multiplyDecimal(priceDelta, quantityText);
    if (pnl === undefined) return undefined;
    total = addDecimal(total, pnl)!;
  }
  return total;
}

/** The verified projection is a single durable source for both display peaks.
 * Older servers may omit the MARK field; only an exact-cycle history row can fill it.
 * Unattributed positions have an observation only, never an inherited strategy peak. */
export function positionMaximumReturnRate(
  position: PositionSnapshot,
  credentialId: string | number | undefined,
  histories: readonly StrategyPositionStateVO[],
  observedReturnRate?: string
): string | undefined {
  const ladder = position.ladder;
  if (!ladder?.positionId || !ladder.cycleKey) {
    return compareDecimal(observedReturnRate, observedReturnRate) === 0
      ? (compareDecimal(observedReturnRate, '0') === -1 ? '0' : observedReturnRate)
      : undefined;
  }
  if (ladder.markMaximumReturnRate !== undefined) {
    const rate = ladder.markMaximumReturnRate;
    return rate != null && compareDecimal(rate, rate) === 0 ? String(rate) : undefined;
  }
  const direction = position.side === 'LONG' || position.side === 'SHORT'
    ? position.side : compareDecimal(position.quantity, '0') === -1 ? 'SHORT' : 'LONG';
  const matching = histories.filter(item =>
    credentialId !== undefined &&
    String(item.credentialId) === String(credentialId) &&
    String(item.positionId ?? '') === ladder.positionId &&
    item.positionCycleKey === ladder.cycleKey &&
    item.symbol?.toUpperCase() === position.symbol.toUpperCase() &&
    item.direction?.toUpperCase() === direction &&
    matchesPositionEntryPrice(position.entryPrice, item.entryPrice)
  );
  const rates = matching.map(item => item.maximumReturnRate)
    .filter((rate): rate is string => compareDecimal(rate, rate) === 0);
  return rates.length ? rates.reduce((peak, rate) => compareDecimal(rate, peak) === 1 ? rate : peak, '0') : undefined;
}

/** An initial valid snapshot is an observation even before the first live MARK tick. */
export function positionObservationPeak(current?: string, observed?: string): string | undefined {
  const validCurrent = compareDecimal(current, current) === 0;
  const validObserved = compareDecimal(observed, observed) === 0;
  if (!validCurrent) return validObserved ? observed : undefined;
  if (!validObserved) return current;
  return compareDecimal(current, observed) === 1 ? current : observed;
}

/** Browser-only observations are never part of a verified strategy cycle. */
export function positionObservationPeakKey(credentialId: string | number | undefined, position: PositionSnapshot): string | undefined {
  const quantitySign = compareDecimal(position.quantity, '0');
  if (credentialId === undefined || credentialId === null || credentialId === '' ||
      (position.ladder?.positionId && position.ladder.cycleKey) ||
      (quantitySign !== 1 && quantitySign !== -1)) return undefined;
  return [credentialId, position.symbol.toUpperCase(), position.side.toUpperCase(), position.entryPrice, position.quantity].join('|');
}

export function retainPositionObservationPeaks(
  peaks: ReadonlyMap<string, string>, credentialId: string | number | undefined, positions: readonly PositionSnapshot[]
): Map<string, string> {
  const keys = new Set(positions.map(position => positionObservationPeakKey(credentialId, position)));
  return new Map([...peaks].filter(([key]) => keys.has(key)));
}

/** Seed each new unverified observation window from its valid initial account snapshot.
 * Never re-seed an existing observed position or a verified strategy cycle. */
export function seedPositionObservationPeaks(
  peaks: ReadonlyMap<string, string>, credentialId: string | number | undefined, positions: readonly PositionSnapshot[]
): Map<string, string> {
  const next = retainPositionObservationPeaks(peaks, credentialId, positions);
  for (const position of positions) {
    const key = positionObservationPeakKey(credentialId, position);
    if (key === undefined || next.has(key)) continue;
    const rate = positionMetrics(position).returnRate;
    if (compareDecimal(rate, rate) === 0) next.set(key, rate!);
  }
  return next;
}

/** Ladder values come from the terminal snapshot; never infer a strategy owner from prices. */
export function positionLadderMetrics(position: PositionSnapshot): {
  maximumReturnRate?: string;
  highestStep?: number;
  confirmedProtectionStep?: number;
  triggerPrice?: string;
} {
  const ladder = position.ladder;
  if (!ladder?.positionId || !ladder.cycleKey) return {};
  const rate = ladder.maximumReturnRate;
  const price = ladder.triggerPrice;
  return {
    maximumReturnRate: rate != null && compareDecimal(rate, rate) === 0 ? String(rate) : undefined,
    highestStep: numeric(ladder.highestStep),
    confirmedProtectionStep: numeric(ladder.confirmedProtectionStep),
    triggerPrice: price != null && compareDecimal(price, '0') === 1 ? String(price) : undefined
  };
}

function samePositionFacts(a: PositionSnapshot, b: PositionSnapshot): boolean {
  return positionSnapshotKey(a.symbol, a.side) === positionSnapshotKey(b.symbol, b.side) &&
    compareDecimal(a.quantity, b.quantity) === 0 && compareDecimal(a.entryPrice, b.entryPrice) === 0;
}

export function mergeAccountPosition(previous: PositionSnapshot | undefined, raw: RawFields): PositionSnapshot {
  const row: PositionSnapshot = previous
    ? { ...previous }
    : {
        symbol: String(raw.s),
        side: String(raw.ps || 'BOTH'),
        quantity: '',
        entryPrice: '',
        markPrice: '',
        unrealizedPnl: '',
        liquidationPrice: '',
        margin: ''
      };
  // ACCOUNT_UPDATE does not contain mark price, leverage or position initial margin. iw is isolated wallet.
  if (compareDecimal(raw.pa, raw.pa) !== undefined) {
    row.quantity = String(raw.pa);
    if (previous && row.quantity !== previous.quantity) row.margin = '';
  }
  if (compareDecimal(raw.ep, raw.ep) !== undefined) row.entryPrice = String(raw.ep);
  if (compareDecimal(raw.up, raw.up) !== undefined) row.unrealizedPnl = String(raw.up);
  if (previous && !samePositionFacts(row, previous)) row.ladder = null;
  return row;
}

export function updateOrders(rows: OrderSnapshot[], raw: RawFields): OrderSnapshot[] {
  const id = exactIntegerId(raw.i);
  if (!raw.s || id === undefined || !raw.X) return rows;
  const remaining = rows.filter(row => row.symbol !== raw.s || row.orderId !== id);
  if (['FILLED', 'CANCELED', 'EXPIRED', 'EXPIRED_IN_MATCH', 'REJECTED'].includes(String(raw.X))) return remaining;
  const previous = rows.find(row => row.symbol === raw.s && row.orderId === id);
  return [
    {
      ...previous,
      symbol: String(raw.s),
      orderId: id,
      clientOrderId: String(raw.c ?? previous?.clientOrderId ?? ''),
      side: String(raw.S ?? previous?.side ?? ''),
      type: String(raw.o ?? previous?.type ?? ''),
      status: String(raw.X),
      price: String(raw.p ?? previous?.price ?? ''),
      originalQuantity: String(raw.q ?? previous?.originalQuantity ?? ''),
      executedQuantity: String(raw.z ?? previous?.executedQuantity ?? ''),
      updateTime: numeric(raw.T) !== undefined ? new Date(Number(raw.T)).toISOString() : (previous?.updateTime ?? '')
    },
    ...remaining
  ];
}

export function accountTrade(
  raw: RawFields,
  credentialId: string | number,
  formatTime: (time: number) => string
): TradeRecord | undefined {
  const quantity = compareDecimal(raw.l, '0'),
    price = compareDecimal(raw.L, '0'),
    tradeId = exactIntegerId(raw.t),
    orderId = exactIntegerId(raw.i),
    time = numeric(raw.T);
  if (
    raw.x !== 'TRADE' ||
    !raw.s ||
    !raw.S ||
    quantity !== 1 ||
    price !== 1 ||
    tradeId === undefined ||
    orderId === undefined ||
    time === undefined
  )
    return undefined;
  return {
    id: `${raw.s}:${tradeId}`,
    credentialId,
    customerName: '',
    userId: '',
    symbol: String(raw.s),
    side: String(raw.S),
    quantity: String(raw.l),
    price: String(raw.L),
    commission: String(raw.n ?? '0'),
    realizedPnl: String(raw.rp ?? '0'),
    tradeTime: formatTime(time),
    exchangeTradeId: tradeId,
    exchangeOrderId: orderId
  };
}

export function mergeTrades(current: TradeRecord[], incoming: TradeRecord[]): TradeRecord[] {
  const rows = new Map<string, TradeRecord>();
  for (const row of [...current, ...incoming]) rows.set(`${row.symbol}:${row.exchangeTradeId}`, row);
  return [...rows.values()]
    .toSorted((a, b) => {
      const byTime = b.tradeTime.localeCompare(a.tradeTime);
      if (byTime !== 0) return byTime;
      const older = BigInt(a.exchangeTradeId),
        newer = BigInt(b.exchangeTradeId);
      return newer > older ? 1 : newer < older ? -1 : 0;
    })
    .slice(0, 100);
}

export function positionSnapshotKey(symbol: string, side?: string): string {
  return `${symbol}:${side || 'BOTH'}`;
}

export interface PositionEventChange {
  revision: number;
  row?: PositionSnapshot;
  exchangeTime?: number;
}

// Merge position facts by exchange transaction time where a leg has been confirmed flat.
// A later HTTP request can join an earlier in-flight Binance V3 read, so request revision alone is insufficient.
export function mergePositionSnapshots(
  snapshot: PositionSnapshot[],
  changes: ReadonlyMap<string, PositionEventChange>,
  snapshotRevision: number
): PositionSnapshot[] {
  const rows = new Map(snapshot.map(row => [positionSnapshotKey(row.symbol, row.side), row]));
  for (const [key, change] of changes) {
    if (!change.row || compareDecimal(change.row.quantity, '0') === 0) {
      const snapshotTime = parseQuantTime(rows.get(key)?.updateTime)?.getTime();
      if (change.exchangeTime !== undefined && snapshotTime !== undefined && snapshotTime > 0) {
        // A proven newer nonzero snapshot is a legitimate reopening, not this closed position.
        if (snapshotTime <= change.exchangeTime) rows.delete(key);
      } else if (change.revision > snapshotRevision) {
        // No comparable timestamp: retain the existing request-revision merge semantics.
        rows.delete(key);
      }
      continue;
    }
    if (change.revision <= snapshotRevision) continue;
    const latest = change.row;
    const snapshotRow = rows.get(key);
    rows.set(
      key,
      snapshotRow
        ? {
            ...snapshotRow,
            ...latest,
            markPrice: snapshotRow.markPrice,
            margin: snapshotRow.quantity === latest.quantity ? snapshotRow.margin : latest.margin,
            leverage: snapshotRow.leverage,
            liquidationPrice: snapshotRow.liquidationPrice,
            ladder: samePositionFacts(snapshotRow, latest) && latest.ladder &&
              latest.ladder.cycleKey === snapshotRow.ladder?.cycleKey &&
              latest.ladder.positionId === snapshotRow.ladder?.positionId ? snapshotRow.ladder : null
          }
        : latest
    );
  }
  return [...rows.values()];
}

/** An account event can hide a valid REST ladder while its position identity is still being replayed. */
export function needsPositionLadderHydration(snapshot: PositionSnapshot[], merged: PositionSnapshot[]): boolean {
  const mergedBySide = new Map(merged.map(row => [positionSnapshotKey(row.symbol, row.side), row]));
  return snapshot.some(row => {
    if (!row.ladder?.positionId || !row.ladder.cycleKey) return false;
    const current = mergedBySide.get(positionSnapshotKey(row.symbol, row.side));
    return current !== undefined && !current.ladder && samePositionFacts(row, current);
  });
}

export function mergePositionSymbolSnapshot(
  current: PositionSnapshot[],
  snapshot: PositionSnapshot[],
  symbol: string,
  changes: ReadonlyMap<string, PositionEventChange>,
  snapshotRevision: number
): PositionSnapshot[] {
  const matchesSymbol = (row: PositionSnapshot) => row.symbol.toUpperCase() === symbol.toUpperCase();
  const symbolChanges = new Map([...changes].filter(([key]) => key.toUpperCase().startsWith(`${symbol.toUpperCase()}:`)));
  const merged = mergePositionSnapshots(snapshot.filter(matchesSymbol), symbolChanges, snapshotRevision);
  return [...current.filter(row => !matchesSymbol(row)), ...merged];
}

export function liveTradePage(rows: TradeRecord[], trade: TradeRecord, page: number, size: number): TradeRecord[] {
  return page === 1 ? mergeTrades(rows, [trade]).slice(0, size) : rows;
}

function protectionToken(value: string | undefined): string {
  return (value || '').trim().toUpperCase();
}

export function protectionPrices(position: PositionSnapshot, orders: ProtectionOrderSnapshot[]): {
  takeProfit: string[]; stopLoss: string[]; unclassified?: string[]
} {
  const direction = protectionToken(position.side);
  const sign = compareDecimal(position.quantity, '0');
  const closingSide = direction === 'SHORT' ? 'BUY' : direction === 'LONG' ? 'SELL'
    : direction === 'BOTH' && sign === -1 ? 'BUY' : direction === 'BOTH' && sign === 1 ? 'SELL' : undefined;
  const takeProfit: string[] = [];
  const stopLoss: string[] = [];
  const unclassified: string[] = [];
  if (!closingSide || (sign !== 1 && sign !== -1)) return { takeProfit, stopLoss };
  for (const order of orders) {
    if (protectionToken(order.symbol) !== protectionToken(position.symbol) ||
      protectionToken(order.positionSide) !== direction || protectionToken(order.side) !== closingSide ||
      !['NEW', 'WORKING', 'ACCEPTED'].includes(protectionToken(order.status)) ||
      (direction === 'BOTH' && order.reduceOnly !== true && order.closePosition !== true) ||
      compareDecimal(order.triggerPrice, '0') !== 1) continue;

    const type = protectionToken(order.type);
    const destination = order.purpose === 'LADDER_TAKE_PROFIT' && ['STOP', 'STOP_MARKET'].includes(type)
      ? takeProfit
      : ['TAKE_PROFIT', 'TAKE_PROFIT_MARKET'].includes(type) ? takeProfit
        : ['STOP', 'STOP_MARKET'].includes(type) ? (order.purpose === 'STOP_LOSS' ? stopLoss : unclassified)
          : type === 'TRAILING_STOP_MARKET' ? stopLoss : undefined;
    if (destination && !destination.some(value => compareDecimal(value, order.triggerPrice) === 0)) {
      destination.push(order.triggerPrice);
    }
  }
  return unclassified.length ? { takeProfit, stopLoss, unclassified } : { takeProfit, stopLoss };
}

export function protectionPriceLines(
  positions: PositionSnapshot[],
  orders: ProtectionOrderSnapshot[],
  symbol: string
): Array<{ value: number; kind: 'takeProfit' | 'stopLoss' }> {
  const lines = new Map<string, { value: number; kind: 'takeProfit' | 'stopLoss' }>();
  for (const position of positions) {
    if (position.symbol.toUpperCase() !== symbol.toUpperCase() || compareDecimal(position.quantity, '0') === 0) continue;
    const prices = protectionPrices(position, orders);
    for (const kind of ['takeProfit', 'stopLoss'] as const) {
      for (const rawValue of prices[kind]) {
        const value = Number(rawValue);
        if (Number.isFinite(value) && value > 0) lines.set(`${kind}:${value}`, { value, kind });
      }
    }
  }
  return [...lines.values()];
}

function verifiedPurpose(row: ProtectionOrderSnapshot, fact?: ProtectionOrderSnapshot) {
  if (!fact?.purpose || !row.clientAlgoId || row.clientAlgoId !== fact.clientAlgoId ||
    row.algoId !== fact.algoId || row.symbol !== fact.symbol || row.positionSide !== fact.positionSide ||
    row.type !== fact.type || row.side !== fact.side ||
    (row.positionSide === 'BOTH' && !row.reduceOnly && !row.closePosition)) return undefined;
  return fact.purpose;
}

/** Reapply stream states (and cancellation tombstones) without discarding a verified purpose. */
export function replayProtectionSnapshot(rows: ProtectionOrderSnapshot[],
    changes: ReadonlyMap<string, { revision: number; row?: ProtectionOrderSnapshot }>, revision: number) {
  const snapshot = new Map(rows.map(row => [row.symbol + ':' + row.algoId, row]));
  for (const [key, change] of changes) {
    if (change.revision <= revision) continue;
    if (!change.row) { snapshot.delete(key); continue; }
    const purpose = verifiedPurpose(change.row, snapshot.get(key)) ?? change.row.purpose;
    snapshot.set(key, { ...change.row, purpose });
  }
  return [...snapshot.values()];
}

export function updateProtectionOrders(
  rows: ProtectionOrderSnapshot[],
  raw: RawFields,
  time: number
): ProtectionOrderSnapshot[] {
  const id = exactIntegerId(raw.aid);
  if (!raw.s || id === undefined || !raw.X) return rows;
  const remaining = rows.filter(row => row.symbol !== raw.s || row.algoId !== id);
  if (['CANCELED', 'CANCELLED', 'EXPIRED', 'REJECTED', 'FINISHED', 'TRIGGERED'].includes(String(raw.X)))
    return remaining;
  const previous = rows.find(row => row.symbol === raw.s && row.algoId === id);
  const row: ProtectionOrderSnapshot = {
      ...previous,
      symbol: String(raw.s),
      algoId: id,
      clientAlgoId: String(raw.caid ?? previous?.clientAlgoId ?? ''),
      status: String(raw.X),
      side: String(raw.S ?? previous?.side ?? ''),
      positionSide: String(raw.ps ?? previous?.positionSide ?? 'BOTH'),
      type: String(raw.o ?? previous?.type ?? ''),
      quantity: String(raw.q ?? previous?.quantity ?? ''),
      triggerPrice: String(raw.tp ?? previous?.triggerPrice ?? ''),
      updateTime: new Date(time).toISOString(),
      reduceOnly: typeof raw.R === 'boolean' ? raw.R : previous?.reduceOnly,
      closePosition: typeof raw.cp === 'boolean' ? raw.cp : previous?.closePosition
  };
  row.purpose = verifiedPurpose(row, previous);
  return [row, ...remaining];
}
