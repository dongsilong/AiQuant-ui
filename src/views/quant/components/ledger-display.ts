// 后端状态机/交易所协议值的展示名称；筛选请求仍提交原始代码。
export const financialEventTypes: Record<string, string> = {
  COMMISSION: '交易手续费',
  FUNDING_FEE: '资金费用',
  REALIZED_PNL: '已实现盈亏'
};
export const reconcileTypes: Record<string, string> = { FULL: '全量对账' };
export const reconcileResults: Record<string, string> = { SUCCESS: '成功', FAILED: '失败', DEGRADED: '需人工核查（保护单或成交归属异常）' };
export const notificationChannels: Record<string, string> = { SYSTEM: '系统通知', EMAIL: '邮件通知' };
export const notificationStatuses: Record<string, string> = {
  PENDING: '待发送',
  SENDING: '发送中',
  SENT: '已发送',
  RETRY: '等待重试',
  FAILED: '发送失败'
};
export const operationTypes: Record<string, string> = { OPEN: '开仓', CLOSE: '平仓', CANCEL: '撤单' };
// 只细化历史及新日志中笼统的请求原因；操作和方向来自同一条记录，不猜测触发信号或成交事实。
export const tradeDecisionReason = (row: { reason?: string; operation?: string; direction?: string; idempotencyKey?: string }): string => {
  if (row.reason?.trim() !== '执行请求') return row.reason ?? '-';
  if (row.operation === 'OPEN' || row.operation === 'CLOSE') {
    const action = row.operation === 'OPEN' ? '开' : '平';
    const request = row.direction === 'LONG' ? action + '多仓执行请求'
      : row.direction === 'SHORT' ? action + '空仓执行请求' : action + '仓执行请求（方向未确认）';
    if (row.operation === 'CLOSE') {
      // 两种保留标识均可能来自硬止损或阶梯退出，不能据此前缀推断具体触发比例。
      if (/^dualhedge-stop-trigger:[1-9]\d*:[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(row.idempotencyKey ?? ''))
        return '保护兜底：' + request;
      if (/^dh-exit:[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(row.idempotencyKey ?? ''))
        return '策略实时退出：' + request;
    }
    return request;
  }
  return '交易执行请求（操作未确认）';
};

export const executionStatuses: Record<string, string> = {
  PENDING: '待确认',
  CONFIRMED: '已确认',
  UNKNOWN: '结果未知',
  FAILED: '执行失败',
  RECOVERED: '已恢复确认'
};
export const protectionTypes: Record<string, string> = {
  HARD_STOP: '固定硬止损',
  LOCAL_STOP: '本地止损保护',
  FIRST_TP: '首次止盈',
  STEP_TP: '阶梯追踪止盈',
  EXCHANGE_CONDITIONAL: '交易所条件保护'
};
export const orderTypes: Record<string, string> = {
  LIMIT: '限价单',
  MARKET: '市价单',
  STOP: '止损限价单',
  STOP_MARKET: '止损市价单',
  TAKE_PROFIT: '止盈限价单',
  TAKE_PROFIT_MARKET: '止盈市价单',
  TRAILING_STOP_MARKET: '追踪止损市价单'
};
export const protectionStatuses: Record<string, string> = {
  NEW: '新建',
  WORKING: '生效中',
  ACCEPTED: '已受理',
  ACTIVE: '活动中',
  PARTIALLY_FILLED: '部分成交',
  FILLED: '已成交',
  FINISHED: '已完成',
  CANCELED: '已撤销',
  CANCELLED: '已撤销',
  EXPIRED: '已过期',
  REJECTED: '已拒绝',
  FAILED: '失败',
  MISSING: '交易所订单缺失',
  CANCEL_FAILED: '撤单失败',
  COMPLETED_OR_MISSING: '已完成或已缺失',
  TRIGGERED: '已触发',
  PENDING: '处理中'
};
// 未识别的交易所状态不得默认为成功或已完成；保留原始代码供故障排查。
export const displayLabel = (labels: Record<string, string>, value: unknown) => {
  if (value === undefined || value === null || value === '') return '-';
  return labels[String(value)] || `未知（${String(value)}）`;
};

export const labelOptions = (labels: Record<string, string>) =>
  Object.entries(labels).map(([value, label]) => ({ value, label }));

// 按字符串展开科学计数法，避免先转 Number 导致价格精度丢失。
export const displayDecimal = (value: unknown, maximumFractionDigits?: number): string => {
  if (value === undefined || value === null || value === '') return '-';
  const text = String(value);
  const match = text.match(/^([+-]?)(\d+)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/);
  if (!match) return text;
  const [, sign, integer, fraction = '', exponent = '0'] = match;
  const digits = integer + fraction;
  const point = integer.length + Number(exponent);
  if (!Number.isSafeInteger(point) || Math.abs(point) > 1000) return text;
  const expanded =
    point <= 0
      ? '0.' + '0'.repeat(-point) + digits
      : point >= digits.length
        ? digits + '0'.repeat(point - digits.length)
        : digits.slice(0, point) + '.' + digits.slice(point);

  if (maximumFractionDigits === undefined) {
    const decimal = expanded
      .replace(/^(0+)(?=\d)/, '')
      .replace(/(\.\d*?)0+$/, '$1')
      .replace(/\.$/, '');
    return /^0(?:\.0*)?$/.test(decimal) ? '0' : (sign === '-' ? '-' : '') + decimal;
  }

  const requestedScale = Number.isFinite(maximumFractionDigits) ? Math.trunc(maximumFractionDigits) : 8;
  const scale = Math.max(0, Math.min(1000, requestedScale));
  const [whole, decimalPart = ''] = expanded.split('.');
  const retainedFraction = decimalPart.slice(0, scale).padEnd(scale, '0');
  const scaledText = (whole + retainedFraction).replace(/^0+(?=\d)/, '') || '0';
  let scaled = BigInt(scaledText);
  if (decimalPart.length > scale && decimalPart.charAt(scale) >= '5') scaled += 1n;

  const rounded = scaled.toString().padStart(scale + 1, '0');
  const result = scale === 0 ? rounded : rounded.slice(0, -scale) + '.' + rounded.slice(-scale);
  const normalized = result
    .replace(/(\.\d*?)0+$/, '$1')
    .replace(/\.$/, '')
    .replace(/^(0+)(?=\d)/, '');
  if (/^0(?:\.0*)?$/.test(normalized)) return '0';
  return (sign === '-' ? '-' : '') + normalized;
};


type DecimalParts = { coefficient: bigint; scale: number };

const decimalParts = (value: unknown): DecimalParts | undefined => {
  if (value === undefined || value === null || value === '') return undefined;
  const match = String(value).trim().match(/^([+-]?)(\d+)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/);
  if (!match) return undefined;
  const [, sign, integer, fraction = '', exponentText = '0'] = match;
  const exponent = Number(exponentText);
  const scale = fraction.length - exponent;
  if (!Number.isSafeInteger(scale) || Math.abs(scale) > 1000) return undefined;
  const digits = BigInt((integer + fraction).replace(/^0+(?=\d)/, '') || '0');
  return { coefficient: (sign === '-' ? -digits : digits) * (scale < 0 ? 10n ** BigInt(-scale) : 1n), scale: Math.max(0, scale) };
};

const normalizedDecimal = (coefficient: bigint, scale: number): string => {
  while (scale > 0 && coefficient % 10n === 0n) {
    coefficient /= 10n;
    scale -= 1;
  }
  const negative = coefficient < 0n;
  const digits = (negative ? -coefficient : coefficient).toString().padStart(scale + 1, '0');
  const result = scale === 0 ? digits : `${digits.slice(0, -scale)}.${digits.slice(-scale)}`;
  return `${negative && coefficient !== 0n ? '-' : ''}${result}`;
};

export const compareDecimal = (left: unknown, right: unknown): number | undefined => {
  const a = decimalParts(left), b = decimalParts(right);
  if (!a || !b) return undefined;
  const scale = Math.max(a.scale, b.scale);
  const x = a.coefficient * 10n ** BigInt(scale - a.scale);
  const y = b.coefficient * 10n ** BigInt(scale - b.scale);
  return x < y ? -1 : x > y ? 1 : 0;
};

export const multiplyDecimal = (left: unknown, right: unknown): string | undefined => {
  const a = decimalParts(left), b = decimalParts(right);
  return a && b ? normalizedDecimal(a.coefficient * b.coefficient, a.scale + b.scale) : undefined;
};

export const addDecimal = (left: unknown, right: unknown): string | undefined => {
  const a = decimalParts(left), b = decimalParts(right);
  if (!a || !b) return undefined;
  const scale = Math.max(a.scale, b.scale);
  return normalizedDecimal(
    a.coefficient * 10n ** BigInt(scale - a.scale) + b.coefficient * 10n ** BigInt(scale - b.scale),
    scale
  );
};

export const divideDecimal = (left: unknown, right: unknown, fractionDigits = 24): string | undefined => {
  const a = decimalParts(left), b = decimalParts(right);
  if (!a || !b || b.coefficient === 0n) return undefined;
  const scale = Number.isFinite(fractionDigits) ? Math.max(0, Math.min(100, Math.trunc(fractionDigits))) : 24;
  const numerator = a.coefficient * 10n ** BigInt(b.scale + scale);
  const denominator = b.coefficient * 10n ** BigInt(a.scale);
  const quotient = numerator / denominator;
  const remainder = numerator % denominator;
  const rounded = (remainder < 0n ? -remainder : remainder) * 2n >= (denominator < 0n ? -denominator : denominator)
    ? quotient + ((numerator < 0n) !== (denominator < 0n) ? -1n : 1n)
    : quotient;
  return normalizedDecimal(rounded, scale);
};


/** Format each currency amount in the aggregated, multi-asset commission display. */
export const displayCommission = (value: unknown): string => {
  if (value === undefined || value === null || value === '') return '—';
  return String(value).replace(
    /([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)\s+([A-Za-z0-9]{2,20})/g,
    (_match, amount: string, asset: string) => displayDecimal(amount, 8) + ' ' + asset
  );
};
