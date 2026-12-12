import type { PageResult } from '@/api/types';
import type { AxiosPromise } from '@/utils/api-types';
import request from '@/utils/request';

export interface TradeHistoryRecord {
  id: string;
  credentialId: string;
  accountName: string;
  symbol: string;
  direction: 'LONG' | 'SHORT' | 'UNKNOWN';
  entryPrice: string | null;
  openingNotional: string | null;
  openingQuantity: string | null;
  openedAt: string;
  closingQuantity: string | null;
  closingNotional: string | null;
  closePrice: string | null;
  remainingQuantity: string | null;
  closingEquity: string | null;
  walletBalance: string | null;
  unrealizedPnl: string | null;
  closingEquityAt: string | null;
  closingEquityCapturedAt: string | null;
  closingEquityResponseReceivedAt: string | null;
  closingEquityCaptureSource: string | null;
  closeEventTime: string | null;
  accountUpdateTransactionTime: string | null;
  realizedPnl: string | null;
  commission: string | null;
  closedAt: string | null;
  status: 'OPEN' | 'PARTIAL' | 'CLOSED' | 'RECONCILE_REQUIRED';
  reconstructionSource: 'EXCHANGE' | 'INFERRED';
  reconciliationStatus: 'VERIFIED' | 'INFERRED' | 'RECONCILE_REQUIRED';
  reconciliationReason?: string | null;
  fillCount: number;
}
export interface TradeHistoryPage extends PageResult<TradeHistoryRecord> {
  incompleteCount: number;
  inferredCount: number;
}
export const listTradeHistory = (
  query: PageQuery & Record<string, string | number | undefined>
): AxiosPromise<TradeHistoryPage> => request({ url: '/quant/trade-history/page', method: 'get', params: query });
