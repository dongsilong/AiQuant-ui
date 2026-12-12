export interface CredentialVO extends BaseEntity {
  id: string | number;
  userId: string | number;
  userName?: string;
  accountName: string;
  maskedApiKey: string;
  signatureType: string;
  runMode: string;
  effectiveTime?: string | null;
  status: string;
  connectionStatus: string;
  tradePermission?: boolean;
  withdrawalDisabled?: boolean;
  remark?: string;
}
export interface CredentialQuery extends PageQuery {
  accountName?: string;
  userId?: string | number;
  status?: string;
}
export interface CredentialForm {
  id?: string | number;
  userId: string | undefined;
  accountName: string;
  apiKey: string;
  secretKey?: string;
  signatureType: string;
  runMode: string;
  effectiveTime?: string | null;
  remark?: string;
}
export interface SymbolVO extends BaseEntity {
  id: string | number;
  symbol: string;
  quoteAsset: string;
  pricePrecision: number;
  quantityPrecision: number;
  priceTickSize: string;
  quantityStep: string;
  marketQuantityStep: string;
  minNotional: string;
  maxLeverage: number;
  exchangeStatus: string;
  status: string;
  favorite?: boolean;
  syncedAt?: string;
}
export interface SymbolQuery extends PageQuery {
  symbol?: string;
  quoteAsset?: string;
  status?: string;
  exchangeStatus?: string;
  favorite?: boolean;
}
export interface RiskVO extends BaseEntity {
  id: number;
  credentialId: number;
  liveEnabled: boolean;
  maxOrderNotional: string;
  dailyLossLimit: string;
  maxOpenPositions: number;
  maxOrdersPerMinute: number;
  websocketDisconnectAction: string;
  positionMismatchAction: string;
  protectionFailureAction: string;
  whitelist: boolean;
  notificationEmails?: string;
}
export interface RiskForm extends Omit<RiskVO, 'id' | 'credentialId' | 'createTime' | 'updateTime'> {
  id?: number;
  credentialId?: number;
}

export interface AccountSnapshot {
  walletBalance: string;
  availableBalance: string;
  marginBalance: string;
  unrealizedPnl: string;
}

export interface DailyAccountBaseline {
  equity: string;
  observedAt: string;
}

export interface PositionSnapshot {
  symbol: string;
  side: string;
  quantity: string;
  entryPrice: string;
  markPrice: string;
  unrealizedPnl: string;
  liquidationPrice: string;
  margin: string | null;
  leverage?: number | null;
  maximumReturnRate?: string;
  takeProfitPrice?: string | null;
  stopLossPrice?: string | null;
  updateTime?: string;
}

export interface OrderSnapshot {
  symbol: string;
  orderId: string;
  clientOrderId: string;
  side: string;
  type: string;
  status: string;
  price: string;
  originalQuantity: string;
  executedQuantity: string;
  updateTime: string;
  averagePrice?: string | null;
  positionSide?: string | null;
  reduceOnly?: boolean | null;
  closePosition?: boolean | null;
  createTime?: string | null;
}
export interface OrderLedgerRow {
  id: string;
  credentialId: string;
  customerName?: string;
  symbol: string;
  orderId?: string | null;
  clientOrderId?: string | null;
  side: string;
  positionSide?: string | null;
  reduceOnly?: boolean | null;
  type: string;
  price: string | null;
  averagePrice?: string | null;
  originalQuantity: string;
  executedQuantity: string;
  tradeCount: number;
  status: string;
  updateTime?: string;
}

export interface ProtectionOrderSnapshot {
  symbol: string;
  algoId: string;
  clientAlgoId: string;
  status: string;
  side: string;
  positionSide: string;
  type: string;
  quantity: string | null;
  triggerPrice: string | null;
  updateTime: string;
  executedQuantity?: string | null;
  reduceOnly?: boolean | null;
  closePosition?: boolean | null;
  actualOrderId?: string | null;
  actualPrice?: string | null;
  createTime?: string | null;
  triggerTime?: string | null;
  workingType?: string | null;
}

export interface TradeSnapshot {
  symbol: string;
  tradeId: string;
  orderId: string;
  side: string;
  quantity: string;
  price: string;
  commission: string;
  realizedPnl: string;
  time: string;
  commissionAsset?: string;
  positionSide?: string;
}

export interface TradeRecord {
  id: string;
  credentialId: string;
  customerName: string;
  userId: string;
  userName?: string;
  symbol: string;
  side: string;
  quantity: string;
  price: string;
  commission: string;
  commissionAsset?: string | null;
  realizedPnl: string;
  positionSide?: string | null;
  tradeTime: string;
  exchangeTradeId: string;
  exchangeOrderId: string;
}

export interface StrategyParameterDescriptor {
  key: string;
  label: string;
  type: 'number' | 'boolean' | 'string' | 'select';
  defaultValue?: number | string | boolean | null;
  required: boolean;
  minimum?: number | string;
  maximum?: number | string;
  minimumExclusive: boolean;
  maximumExclusive: boolean;
  options: string[];
  description?: string;
}

export interface StrategyPluginVO {
  code: string;
  version: string;
  name: string;
  paramsExample?: Record<string, number | string | boolean>;
  parameters?: StrategyParameterDescriptor[];
}

export interface ClosePositionForm {
  credentialId: string | number;
  symbol: string;
  side: string;
  positionSide: string;
  quantity: string;
  idempotencyKey: string;
}

export interface PriceSnapshot {
  symbol: string;
  lastTradePrice: string;
  markPrice: string;
  observedAt: string;
}

export interface KlineSnapshot {
  openTime: string;
  closeTime: string;
  open: string;
  high: string;
  low: string;
  close: string;
  volume: string;
  closed: boolean;
}

export interface CancelOrderForm {
  credentialId: string | number;
  symbol: string;
  orderId: string;
  clientOrderId?: string;
  idempotencyKey: string;
}

export interface StrategyVO extends BaseEntity {
  id: number | string;
  strategyName: string;
  pluginCode: string;
  pluginVersion?: string;
  strategyType?: string;
  maxOpenCount?: number;
  defaultInterval?: string;
  defaultOpenRatio?: string;
  defaultStopLossRatio?: string;
  stopLossRatio?: string;
  hardStopMarginLossRatio?: string;
  defaultLeverage?: number;
  defaultMarginMode?: string;
  paramsJson?: string;
  status: string;
}
export type StrategyForm = Partial<Omit<StrategyVO, 'defaultOpenRatio' | 'defaultStopLossRatio' | 'stopLossRatio' | 'hardStopMarginLossRatio'>> & Pick<StrategyVO, 'strategyName' | 'pluginCode'> & {
  defaultOpenRatio?: string;
  defaultStopLossRatio?: string;
  stopLossRatio?: string;
  hardStopMarginLossRatio?: string;
};
export interface StrategyAccountBinding {
  id?: number | string;
  strategyId?: number | string;
  credentialId: number | string;
  status?: string;
}
export interface StrategyUserBinding {
  id?: number | string;
  strategyId?: number | string;
  userId: number | string;
  status?: string;
}
export interface StrategySymbolBinding {
  id?: number | string;
  strategyId?: number | string;
  symbolId: number | string;
  intervalCode?: string;
  openRatio?: string;
  stopLossRatio?: string;
  hardStopMarginLossRatio?: string;
  leverage?: number;
  marginMode?: string;
  paramsJson?: string;
  status?: string;
  runtimeEnabled?: boolean;
}
export interface StrategyPreflightResult {
  valid: boolean;
  instanceCount: number;
  accounts: Array<{ credentialId: number | string; accountName?: string }>;
  symbols: Array<{
    symbolId: number | string;
    symbol?: string;
    intervalCode?: string;
    openRatio?: string;
    stopLossRatio?: string;
    leverage?: number;
    marginMode?: string;
  }>;
  errors: string[];
  warnings: string[];
}
export interface StrategyInstanceVO {
  id: number | string;
  strategyId?: number | string;
  strategyName?: string;
  strategySymbolId?: number | string;
  runtimeEnabled?: boolean;
  strategyEnabled?: boolean;
  runtimeActive?: boolean;
  credentialId?: number | string;
  accountName?: string;
  symbol?: string;
  status?: string;
  lastSignalAt?: string;
  lastError?: string;
}
export interface StrategyQuery extends PageQuery {
  strategyName?: string;
  status?: string;
}
export interface StrategyInstanceQuery extends PageQuery {
  credentialId?: number | string;
  status?: string;
}
export interface StrategyPositionStateQuery extends PageQuery {
  credentialId?: number | string;
  status?: string;
}
export interface StrategyPositionStateVO {
  id: number | string;
  instanceId?: number | string;
  positionId?: number | string;
  positionCycleKey?: string;
  instanceName?: string;
  pluginCode?: string;
  credentialId?: number | string;
  status?: string;
  statusLabel?: string;
  direction?: string;
  directionLabel?: string;
  symbol?: string;
  entryPrice?: string;
  positionQty?: string;
  initialPositionQty?: string;
  initialMargin?: string;
  frozenLeverage?: number;
  maximumReturnRate?: string;
  ladderMaximumReturnRate?: string;
  highestPriceSinceEntry?: string;
  lowestPriceSinceEntry?: string;
  highestStep?: number;
  confirmedProtectionStep?: number;
  firstTakeProfitTriggered?: boolean;
  pendingAction?: string;
  recoveryRequired?: boolean;
  recoveryRequiredLabel?: string;
  unsafeRecovery?: boolean;
  updatedAt?: string;
}
export interface QuantAccountStreamEvent {
  type: string;
  credentialId?: number | string;
  eventTime?: string;
  performance?: StrategyPositionPerformanceEvent;
  account?: AccountSnapshot;
  accountSnapshotAvailable?: boolean;
  positionsSnapshotAvailable?: boolean;
  positionsSnapshotSkipped?: boolean;
  positions?: PositionSnapshot[];
  ordersSnapshotAvailable?: boolean;
  orders?: OrderSnapshot[];
  rawJson?: string;
  snapshotAvailable?: boolean;
}

export interface StrategySlopeTelemetryEvent {
  type?: string;
  strategyId?: number | string;
  instanceId?: number | string;
  credentialId?: number | string;
  symbol?: string;
  interval?: string;
  currentPrice?: string | null;
  referenceOpenPrice?: string | null;
  slopePercent?: string | null;
  degrees?: string | null;
  entryThreshold?: string | null;
  entryApproved?: boolean;
  eventTime?: string | null;
  receivedAt?: string | null;
  sequence?: number;
  slopeReady?: boolean;
  ma5?: string | null;
  ma7?: string | null;
  maTrend?: string | null;
  maReady?: boolean;
  maBlockReason?: string | null;
  maLastClosedKlineOpenTime?: string | null;
  maEventTime?: string | null;
  maReceivedAt?: string | null;
  slopeFreshForMillis?: number;
  maFreshForMillis?: number;
  publishedAt?: string | null;
  displayCurrentPrice?: string | null;
  displayReferenceOpenPrice?: string | null;
  displaySlopePercent?: string | null;
  displayDegrees?: string | null;
  displayEventTime?: string | null;
  displayReceivedAt?: string | null;
  displayFreshForMillis?: number;
  displaySource?: string | null;
  dataSource?: string;
  slopeBlockReason?: string | null;
}

export interface StrategyPositionPerformanceEvent {
  credentialId?: number | string;
  instanceId?: number | string;
  positionId?: number | string;
  positionCycleKey?: string;
  symbol?: string;
  pluginCode?: string;
  direction?: string;
  entryPrice?: string | null;
  initialPositionQty?: string | null;
  initialMargin?: string | null;
  highestPriceSinceEntry?: string | null;
  lowestPriceSinceEntry?: string | null;
  maximumReturnRate?: string | null;
  highestStep?: number | null;
  confirmedProtectionStep?: number | null;
  frozenLeverage?: number | null;
  ladderMaximumReturnRate?: string | null;
  updatedAt?: string | null;
}

export interface DashboardOverview {
  credentialCount: number;
  positionCount: number;
  orderCount: number;
  tradeCount: number;
  runningInstanceCount: number;
  unknownExecutionCount: number;
  pendingNotificationCount: number;
}
export interface ExecutionRecordVO {
  id: number | string;
  credentialId?: number | string;
  accountName?: string;
  symbol?: string;
  exchangeOrderId?: number | string | null;
  executionStatus?: string;
  exchangeOrderStatus?: string;
  operationType?: string;
  idempotencyKey?: string;
  createdAt?: string;
  updatedAt?: string;
}
export interface ExecutionQuery extends PageQuery {
  symbol?: string;
  startTime?: string;
  endTime?: string;
  credentialId?: number | string;
  executionStatus?: string;
  exchangeOrderStatus?: string;
}
/** 当前应用节点的 Binance WebSocket 传输模式（需要基础设施权限）。 */
export interface WebSocketTransportInfo {
  transport: 'RAW_OKHTTP' | 'BINANCE_SDK';
  scope: 'THIS_NODE';
  streamsReconnected?: number;
}

/** All identifiers are serialized as strings to preserve Binance/Snowflake precision. */
export interface UnresolvedLiveDispatch {
  credentialId: string;
  symbol: string;
  dispatchKey: string;
  operation: string | null;
  clientOrderId: string | null;
  status: string | null;
  exchangeOrderId: string | null;
  strategyInstanceId: string | null;
  leaseEpoch: string | null;
  /** UTC ISO-8601 timestamp returned by the dispatch inspection API. */
  blockedAt: string | null;
}

/** Only lifetime verified Binance fill facts, NOT a current strategy position. */
export interface StrategyFillAuditSummary {
  credentialId: string;
  strategyId: string;
  instanceId: string;
  symbol: string;
  allocationScope: 'LIFETIME_VERIFIED_FILLS_NOT_OPEN_POSITION';
  fillCount: string;
  boughtQty: string;
  soldQty: string;
  boughtNotional: string;
  soldNotional: string;
  totalFees: string | null;
  feeAsset: string | null;
  feeBreakdown: Array<{ asset: string; amount: string }>;
  realizedPnl: string;
}

