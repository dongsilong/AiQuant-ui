import type {
  KlineSnapshot,
  OrderSnapshot,
  PositionSnapshot,
  ProtectionOrderSnapshot,
  StrategyPositionStateVO,
  TradeRecord
} from '@/api/quant/types';

type RawFields = Record<string, unknown>;

/** Calculate bounded retry delay for account SSE reconnects. */
export function accountStreamRetryDelay(retryCount: number, leaseNotOwned = false): number {
  const baseDelay = leaseNotOwned ? 5000 : 3000;
  const exponent = Math.min(4, Math.max(0, Math.floor(retryCount)));
  return Math.min(baseDelay * 2 ** exponent, 30000);
}

/** Build a de-duplicated market subscription list for the chart and open positions. */
export function terminalMarketSubscriptions(
  chart: { symbol: string; interval: string },
  positions: ReadonlyArray<{ symbol: string; quantity: string | number }>
): Array<{ symbol: string; interval: string }> {
  const subscriptions = new Map<string, { symbol: string; interval: string }>();
  const add = (symbol: string, interval: string) => {
    const normalized = symbol.trim().toUpperCase();
    if (normalized) subscriptions.set(`${normalized}:${interval}`, { symbol: normalized, interval });
  };
  add(chart.symbol, chart.interval);
  positions.forEach(position => {
    const quantity = decimal(position.quantity);
    if (!quantity || quantity.coefficient === 0n) return;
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

type Decimal = { coefficient: bigint; scale: number };

function exchangeDecimal(value: unknown): string | undefined {
  return typeof value === 'string' && decimal(value) !== undefined ? value : undefined;
}

function decimal(value: unknown): Decimal | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  const match = String(value).trim().match(/^([+-]?)(\d+)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/);
  if (!match) return undefined;
  const fraction = match[3] || '';
  const exponent = Number(match[4] || 0);
  if (!Number.isSafeInteger(exponent) || Math.abs(exponent) > 100) return undefined;
  let coefficient = BigInt(`${match[2]}${fraction}`) * (match[1] === '-' ? -1n : 1n);
  let scale = fraction.length - exponent;
  if (scale < 0) {
    coefficient *= 10n ** BigInt(-scale);
    scale = 0;
  }
  while (scale > 0 && coefficient % 10n === 0n) {
    coefficient /= 10n;
    scale--;
  }
  return { coefficient, scale };
}

function alignDecimal(left: Decimal, right: Decimal): [bigint, bigint, number] {
  const scale = Math.max(left.scale, right.scale);
  return [
    left.coefficient * 10n ** BigInt(scale - left.scale),
    right.coefficient * 10n ** BigInt(scale - right.scale),
    scale
  ];
}

function addDecimal(left: Decimal, right: Decimal): Decimal {
  const [a, b, scale] = alignDecimal(left, right);
  return { coefficient: a + b, scale };
}

function multiplyDecimal(left: Decimal, right: Decimal): Decimal {
  return { coefficient: left.coefficient * right.coefficient, scale: left.scale + right.scale };
}

function divideDecimal(left: Decimal, right: Decimal, precision = 12): Decimal | undefined {
  if (right.coefficient === 0n) return undefined;
  const negative = (left.coefficient < 0n) !== (right.coefficient < 0n);
  const top = (left.coefficient < 0n ? -left.coefficient : left.coefficient) * 10n ** BigInt(precision + right.scale);
  const bottom = (right.coefficient < 0n ? -right.coefficient : right.coefficient) * 10n ** BigInt(left.scale);
  let coefficient = top / bottom;
  if ((top % bottom) * 2n >= bottom) coefficient++;
  return { coefficient: negative ? -coefficient : coefficient, scale: precision };
}

function decimalNumber(value: Decimal): number {
  const negative = value.coefficient < 0n;
  const digits = (negative ? -value.coefficient : value.coefficient).toString().padStart(value.scale + 1, '0');
  const whole = value.scale ? digits.slice(0, -value.scale) : digits;
  const fraction = value.scale ? digits.slice(-value.scale) : '';
  return Number(`${negative ? '-' : ''}${whole}${fraction ? `.${fraction}` : ''}`);
}

function decimalString(value: Decimal): string {
  const negative = value.coefficient < 0n;
  const digits = (negative ? -value.coefficient : value.coefficient).toString().padStart(value.scale + 1, '0');
  const whole = value.scale ? digits.slice(0, -value.scale) : digits;
  const fraction = value.scale ? digits.slice(-value.scale).replace(/0+$/, '') : '';
  return `${negative ? '-' : ''}${whole}${fraction ? `.${fraction}` : ''}`;
}

export function decimalAddStrings(left: unknown, right: unknown): string | undefined {
  const a = decimal(left);
  const b = decimal(right);
  return a && b ? decimalString(addDecimal(a, b)) : undefined;
}

export function decimalPercentChange(current: unknown, baseline: unknown): string | undefined {
  const a = decimal(current);
  const b = decimal(baseline);
  if (!a || !b || b.coefficient <= 0n) return undefined;
  const [currentValue, baselineValue, scale] = alignDecimal(a, b);
  const difference: Decimal = { coefficient: currentValue - baselineValue, scale };
  const percent = multiplyDecimal(difference, { coefficient: 100n, scale: 0 });
  const result = divideDecimal(percent, b, 12);
  return result ? decimalString(result) : undefined;
}

export function decimalToFixed(value: unknown, digits: number): string | undefined {
  const parsed = decimal(value);
  if (!parsed || !Number.isInteger(digits) || digits < 0 || digits > 100) return undefined;
  let coefficient = parsed.coefficient;
  if (parsed.scale > digits) {
    const divisor = 10n ** BigInt(parsed.scale - digits);
    const negative = coefficient < 0n;
    const absolute = negative ? -coefficient : coefficient;
    let rounded = absolute / divisor;
    if ((absolute % divisor) * 2n >= divisor) rounded++;
    coefficient = negative ? -rounded : rounded;
  } else if (parsed.scale < digits) {
    coefficient *= 10n ** BigInt(digits - parsed.scale);
  }
  const negative = coefficient < 0n;
  const raw = (negative ? -coefficient : coefficient).toString().padStart(digits + 1, '0');
  return `${negative ? '-' : ''}${digits ? raw.slice(0, -digits) : raw}${digits ? `.${raw.slice(-digits)}` : ''}`;
}

export function decimalSign(value: unknown): -1 | 0 | 1 | undefined {
  const parsed = decimal(value);
  return parsed ? parsed.coefficient < 0n ? -1 : parsed.coefficient > 0n ? 1 : 0 : undefined;
}

/** Accept only exact positive decimal strings from market-stream JSON. */
export function marketEventPrice(value: unknown): string | undefined {
  return typeof value === 'string' && decimalSign(value) === 1 ? value : undefined;
}

/** Accept exact decimal strings from REST and SSE KLINE payloads. */
export function marketKlineSnapshot(value: unknown): KlineSnapshot | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const kline = value as Record<string, unknown>;
  if (
    typeof kline.openTime !== 'string' ||
    !Number.isFinite(Date.parse(kline.openTime)) ||
    typeof kline.closeTime !== 'string' ||
    !Number.isFinite(Date.parse(kline.closeTime)) ||
    typeof kline.open !== 'string' ||
    decimalSign(kline.open) !== 1 ||
    typeof kline.high !== 'string' ||
    decimalSign(kline.high) !== 1 ||
    typeof kline.low !== 'string' ||
    decimalSign(kline.low) !== 1 ||
    typeof kline.close !== 'string' ||
    decimalSign(kline.close) !== 1 ||
    typeof kline.volume !== 'string' ||
    decimalSign(kline.volume) === undefined ||
    decimalSign(kline.volume) === -1 ||
    typeof kline.closed !== 'boolean'
  ) return undefined;
  return value as KlineSnapshot;
}

export function decimalStringValue(value: unknown): string | undefined {
  const parsed = decimal(value);
  return parsed ? decimalString(parsed) : undefined;
}

export function decimalCompare(left: unknown, right: unknown): -1 | 0 | 1 | undefined {
  const a = decimal(left);
  const b = decimal(right);
  if (!a || !b) return undefined;
  const [leftValue, rightValue] = alignDecimal(a, b);
  return leftValue < rightValue ? -1 : leftValue > rightValue ? 1 : 0;
}

export function decimalMaxStrings(...values: unknown[]): string | undefined {
  let maximum: Decimal | undefined;
  for (const value of values) {
    const parsed = decimal(value);
    if (parsed && (!maximum || decimalCompare(decimalString(parsed), decimalString(maximum)) === 1)) maximum = parsed;
  }
  return maximum ? decimalString(maximum) : undefined;
}

export function decimalMinStrings(...values: unknown[]): string | undefined {
  let minimum: Decimal | undefined;
  for (const value of values) {
    const parsed = decimal(value);
    if (parsed && (!minimum || decimalCompare(decimalString(parsed), decimalString(minimum)) === -1)) minimum = parsed;
  }
  return minimum ? decimalString(minimum) : undefined;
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
  const idPreserved = rawJson.replace(/("(?:i|t|aid)"\s*:\s*)(\d+)(?=\s*[,}])/g, '$1"$2"');
  return JSON.parse(idPreserved) as BinanceAccountEvent;
}

/** Preserve the exact exchange decimal quantity when submitting a close command. */
export function exactCloseQuantity(value: string): string | undefined {
  const signed = value.trim();
  if (!/^-?\d+(?:\.\d+)?$/.test(signed)) return undefined;
  const positive = signed.startsWith('-') ? signed.slice(1) : signed;
  return /[1-9]/.test(positive) ? positive : undefined;
}

function positionPnl(item: PositionSnapshot, liveMark?: string): Decimal | undefined {
  const freshMark = decimal(liveMark);
  const mark = freshMark && freshMark.coefficient > 0n ? freshMark : decimal(item.markPrice);
  const validMark = mark && mark.coefficient > 0n ? mark : undefined;
  const quantity = decimal(item.quantity);
  const entry = decimal(item.entryPrice);
  let calculated: Decimal | undefined;
  if (validMark && entry && entry.coefficient > 0n && quantity) {
    const short = quantity.coefficient < 0n || item.side === 'SHORT';
    const [entryValue, markValue, scale] = alignDecimal(entry, validMark);
    const difference = short ? entryValue - markValue : markValue - entryValue;
    const absoluteQuantity = { ...quantity, coefficient: quantity.coefficient < 0n ? -quantity.coefficient : quantity.coefficient };
    calculated = multiplyDecimal({ coefficient: difference, scale }, absoluteQuantity);
  }
  return freshMark && freshMark.coefficient > 0n ? calculated : decimal(item.unrealizedPnl) ?? calculated;
}

/** Return exact decimal strings for single-position monetary display fields. */
export function positionMetricStrings(item: PositionSnapshot, liveMark?: string) {
  const freshMark = decimal(liveMark);
  const mark = freshMark && freshMark.coefficient > 0n ? freshMark : decimal(item.markPrice);
  const validMark = mark && mark.coefficient > 0n ? mark : undefined;
  const quantity = decimal(item.quantity);
  const pnl = positionPnl(item, liveMark);
  const notional = validMark && quantity
    ? multiplyDecimal({ ...quantity, coefficient: quantity.coefficient < 0n ? -quantity.coefficient : quantity.coefficient }, validMark)
    : undefined;
  const leverage = decimal(item.leverage);
  const margin = freshMark && freshMark.coefficient > 0n && leverage && leverage.coefficient > 0n && notional
    ? divideDecimal(notional, leverage)
    : decimal(item.margin);
  const returnRate = pnl && margin && margin.coefficient > 0n
    ? divideDecimal(multiplyDecimal(pnl, { coefficient: 100n, scale: 0 }), margin, 8)
    : undefined;
  return {
    markPriceText: validMark ? decimalString(validMark) : undefined,
    unrealizedPnlText: pnl ? decimalString(pnl) : undefined,
    notionalText: notional ? decimalString(notional) : undefined,
    returnRateText: returnRate ? decimalString(returnRate) : undefined
  };
}

export function positionMetrics(item: PositionSnapshot, liveMark?: string) {
  const metrics = positionMetricStrings(item, liveMark);
  return {
    ...item,
    markPrice: metrics.markPriceText,
    unrealizedPnl: metrics.unrealizedPnlText,
    notional: metrics.notionalText,
    returnRate: metrics.returnRateText
  };
}

/** Sum exchange-snapshot PnL as an exact decimal string for account-level calculations. */
export function aggregateSnapshotPositionPnl(positions: ReadonlyArray<PositionSnapshot>): string | undefined {
  let total: Decimal = { coefficient: 0n, scale: 0 };
  for (const position of positions) {
    const quantity = decimal(position.quantity);
    if (!quantity) return undefined;
    if (quantity.coefficient === 0n) continue;
    const pnl = decimal(position.unrealizedPnl);
    if (!pnl) return undefined;
    total = addDecimal(total, pnl);
  }
  return decimalString(total);
}

/** Sum unrealized PnL only when every open position has a fresh mark-price sample. */
export function aggregateLivePositionPnl(
  positions: ReadonlyArray<PositionSnapshot>,
  marks: ReadonlyMap<string, { price: string; receivedAt: number }>,
  now: number,
  maxAgeMs = 3000
): string | undefined {
  let total: Decimal = { coefficient: 0n, scale: 0 };
  for (const position of positions) {
    const quantity = decimal(position.quantity);
    if (!quantity) return undefined;
    if (quantity.coefficient === 0n) continue;
    const mark = marks.get(position.symbol.toUpperCase());
    const markPrice = decimal(mark?.price);
    if (!mark || !markPrice || markPrice.coefficient <= 0n || mark.receivedAt > now || now - mark.receivedAt > maxAgeMs) return undefined;
    const pnl = positionPnl(position, mark.price);
    if (!pnl) return undefined;
    total = addDecimal(total, pnl);
  }
  return decimalString(total);
}

function samePositionEntryPrice(left: unknown, right: unknown): boolean {
  const a = decimal(left);
  const b = decimal(right);
  if (!a || !b || b.coefficient <= 0n) return false;
  const [leftValue, rightValue, scale] = alignDecimal(a, b);
  const difference = leftValue >= rightValue ? leftValue - rightValue : rightValue - leftValue;
  const absoluteDifference: Decimal = { coefficient: difference, scale };
  const relativeTolerance = multiplyDecimal(b, { coefficient: 1n, scale: 6 });
  const absoluteTolerance: Decimal = { coefficient: 1n, scale: 8 };
  return decimalCompare(decimalString(absoluteDifference), decimalString(relativeTolerance))! <= 0
    || decimalCompare(decimalString(absoluteDifference), decimalString(absoluteTolerance))! <= 0;
}

/** Return the highest Binance-style return-rate sample for this position cycle. */
export function positionMaximumReturnRate(
  position: PositionSnapshot,
  credentialId: string | number | undefined,
  histories: readonly StrategyPositionStateVO[],
  currentReturnRate?: string
): string | undefined {
  const quantity = decimal(position.quantity);
  const direction =
    position.side === 'LONG' || position.side === 'SHORT'
      ? position.side
      : quantity !== undefined && quantity.coefficient < 0n
        ? 'SHORT'
        : 'LONG';
  const matching = histories.filter(
    item =>
      credentialId !== undefined &&
      String(item.credentialId) === String(credentialId) &&
      item.symbol?.toUpperCase() === position.symbol.toUpperCase() &&
      item.direction?.toUpperCase() === direction &&
      samePositionEntryPrice(item.entryPrice, position.entryPrice)
  );
  const rates = [...matching.map(item => item.maximumReturnRate), currentReturnRate].filter(value => decimal(value) !== undefined);
  return rates.length ? decimalMaxStrings('0', ...rates) : undefined;
}

/**
 * Return the contract-price peak and confirmed ladder steps used by kline_slope_rate.
 * Unlike maximumReturnRate, this metric is reconstructed from the persisted TRADE-price extremum.
 */
export function positionLadderMetrics(
  position: PositionSnapshot,
  credentialId: string | number | undefined,
  histories: readonly StrategyPositionStateVO[]
): { maximumReturnRate?: string; highestStep?: number; confirmedProtectionStep?: number } {
  const quantity = decimal(position.quantity);
  const direction =
    position.side === 'LONG' || position.side === 'SHORT'
      ? position.side
      : quantity !== undefined && quantity.coefficient < 0n
        ? 'SHORT'
        : 'LONG';
  const matching = histories.filter(
    item =>
      credentialId !== undefined &&
      String(item.credentialId) === String(credentialId) &&
      item.symbol?.toUpperCase() === position.symbol.toUpperCase() &&
      item.direction?.toUpperCase() === direction &&
      item.pluginCode?.toLowerCase() === 'kline_slope_rate' &&
      item.status?.toUpperCase() !== 'CLOSED' &&
      (decimal(item.positionQty ?? item.initialPositionQty)?.coefficient ?? 0n) > 0n &&
      samePositionEntryPrice(item.entryPrice, position.entryPrice)
  );
  const state = matching.toSorted((a, b) => String(a.updatedAt || '').localeCompare(String(b.updatedAt || ''))).at(-1);
  if (!state) return {};

  const maximumReturnRate = decimal(state.ladderMaximumReturnRate) ? decimalString(decimal(state.ladderMaximumReturnRate)!) : undefined;
  const highestStep = numeric(state.highestStep);
  const confirmedProtectionStep = numeric(state.confirmedProtectionStep);
  return {
    ...(maximumReturnRate === undefined ? {} : { maximumReturnRate }),
    ...(highestStep === undefined ? {} : { highestStep }),
    ...(confirmedProtectionStep === undefined ? {} : { confirmedProtectionStep })
  };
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
  const quantity = exchangeDecimal(raw.pa);
  const entryPrice = exchangeDecimal(raw.ep);
  const unrealizedPnl = exchangeDecimal(raw.up);
  if (quantity !== undefined) {
    row.quantity = quantity;
    if (previous && row.quantity !== previous.quantity) row.margin = '';
  }
  if (entryPrice !== undefined) row.entryPrice = entryPrice;
  if (unrealizedPnl !== undefined) row.unrealizedPnl = unrealizedPnl;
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
      price: exchangeDecimal(raw.p) ?? previous?.price ?? '',
      originalQuantity: exchangeDecimal(raw.q) ?? previous?.originalQuantity ?? '',
      executedQuantity: exchangeDecimal(raw.z) ?? previous?.executedQuantity ?? '',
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
  const quantityValue = exchangeDecimal(raw.l),
    priceValue = exchangeDecimal(raw.L),
    quantity = decimal(quantityValue),
    price = decimal(priceValue),
    tradeId = exactIntegerId(raw.t),
    orderId = exactIntegerId(raw.i),
    time = numeric(raw.T);
  if (
    raw.x !== 'TRADE' ||
    !raw.s ||
    !raw.S ||
    !quantity ||
    quantity.coefficient <= 0n ||
    !price ||
    price.coefficient <= 0n ||
    (raw.n !== undefined && exchangeDecimal(raw.n) === undefined) ||
    (raw.rp !== undefined && exchangeDecimal(raw.rp) === undefined) ||
    tradeId === undefined ||
    orderId === undefined ||
    time === undefined
  )
    return undefined;
  return {
    id: `${raw.s}:${tradeId}`,
    credentialId: String(credentialId),
    customerName: '',
    userId: '',
    symbol: String(raw.s),
    side: String(raw.S),
    quantity: quantityValue!,
    price: priceValue!,
    commission: exchangeDecimal(raw.n) ?? '0',
    realizedPnl: exchangeDecimal(raw.rp) ?? '0',
    tradeTime: formatTime(time),
    exchangeTradeId: tradeId,
    exchangeOrderId: orderId
  };
}

export function mergeTrades(current: TradeRecord[], incoming: TradeRecord[]): TradeRecord[] {
  const rows = new Map<string, TradeRecord>();
  for (const row of [...current, ...incoming]) {
    const key = `${row.symbol}:${row.exchangeTradeId}`;
    const previous = rows.get(key);
    rows.set(
      key,
      previous
        ? {
            ...previous,
            ...row,
            customerName: row.customerName || previous.customerName,
            userId: row.userId === '' ? previous.userId : row.userId,
            userName: row.userName || previous.userName
          }
        : row
    );
  }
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

// Merge a REST snapshot with position events received after that snapshot started.
export function mergePositionSnapshots(
  snapshot: PositionSnapshot[],
  changes: ReadonlyMap<string, { revision: number; row?: PositionSnapshot }>,
  snapshotRevision: number
): PositionSnapshot[] {
  const rows = new Map(snapshot.map(row => [positionSnapshotKey(row.symbol, row.side), row]));
  for (const [key, change] of changes) {
    if (change.revision <= snapshotRevision) continue;
    if (!change.row || decimal(change.row.quantity)?.coefficient === 0n) {
      rows.delete(key);
      continue;
    }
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
            liquidationPrice: snapshotRow.liquidationPrice
          }
        : latest
    );
  }
  return [...rows.values()];
}

export function mergePositionSymbolSnapshot(
  current: PositionSnapshot[],
  snapshot: PositionSnapshot[],
  symbol: string,
  changes: ReadonlyMap<string, { revision: number; row?: PositionSnapshot }>,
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

export function protectionPrices(position: PositionSnapshot, orders: ProtectionOrderSnapshot[]) {
  const closingSide = position.side === 'SHORT' || (decimal(position.quantity)?.coefficient ?? 0n) < 0n ? 'BUY' : 'SELL';
  const matching = orders.filter(
    order =>
      order.symbol === position.symbol &&
      order.positionSide === position.side &&
      order.side === closingSide &&
      ['NEW', 'WORKING', 'ACCEPTED'].includes(order.status) &&
      (position.side !== 'BOTH' || order.reduceOnly === true || order.closePosition === true) &&
      (decimal(order.triggerPrice)?.coefficient ?? 0n) > 0n
  );
  const prices = (types: string[]) => [
    ...new Set(
      matching.filter(order => types.includes(order.type)).map(order => order.triggerPrice).filter((price): price is string => price !== null)
    )
  ];
  return { takeProfit: prices(['TAKE_PROFIT', 'TAKE_PROFIT_MARKET']), stopLoss: prices(['STOP', 'STOP_MARKET']) };
}

export function protectionPriceLines(
  positions: PositionSnapshot[],
  orders: ProtectionOrderSnapshot[],
  symbol: string
): Array<{ value: number; kind: 'takeProfit' | 'stopLoss' }> {
  const lines = new Map<string, { value: number; kind: 'takeProfit' | 'stopLoss' }>();
  for (const position of positions) {
    if (position.symbol.toUpperCase() !== symbol.toUpperCase() || decimal(position.quantity)?.coefficient === 0n) continue;
    const prices = protectionPrices(position, orders);
    for (const [kind, values] of Object.entries(prices) as Array<['takeProfit' | 'stopLoss', string[]]>) {
      for (const rawValue of values) {
        const exactValue = decimal(rawValue);
        const value = exactValue ? decimalNumber(exactValue) : Number.NaN;
        if (Number.isFinite(value) && value > 0) lines.set(`${kind}:${rawValue}`, { value, kind });
      }
    }
  }
  return [...lines.values()];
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
  return [
    {
      ...previous,
      symbol: String(raw.s),
      algoId: id,
      clientAlgoId: String(raw.caid ?? previous?.clientAlgoId ?? ''),
      status: String(raw.X),
      side: String(raw.S ?? previous?.side ?? ''),
      positionSide: String(raw.ps ?? previous?.positionSide ?? 'BOTH'),
      type: String(raw.o ?? previous?.type ?? ''),
      quantity: exchangeDecimal(raw.q) ?? previous?.quantity ?? '',
      triggerPrice: exchangeDecimal(raw.tp) ?? previous?.triggerPrice ?? '',
      updateTime: new Date(time).toISOString(),
      reduceOnly: typeof raw.R === 'boolean' ? raw.R : previous?.reduceOnly,
      closePosition: typeof raw.cp === 'boolean' ? raw.cp : previous?.closePosition
    },
    ...remaining
  ];
}
