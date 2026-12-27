<template>
  <div>
    <el-alert
      class="history-note"
      type="info"
      :closable="false"
      title="一行代表一个持仓周期；开仓名义金额按实际成交数量 × 加权开仓价计算，不等同于实际保证金。手续费按资产分别汇总，不跨资产相加。旧记录缺少事实时显示待核实；时间为北京时间。账户权益和钱包余额是平仓事件触发后读取的 Binance REST 当前账户总览，代表查询响应时的状态，不是平仓成交时刻的精确历史权益；新记录括号内为 REST 响应到达时间，旧记录回退显示数据库记录时间。"
    />
    <el-alert
      v-if="incompleteCount"
      class="history-note"
      type="warning"
      :closable="false"
      :title="`${incompleteCount} 个账户与交易对的成交链不完整或来源不明确，相关范围已标记待核实，不计入可靠交易归集。`"
    />
    <el-alert
      v-if="inferredCount"
      class="history-note"
      type="warning"
      :closable="false"
      :title="`${inferredCount} 条记录由旧成交推断重建：按最早一笔成交时为空仓假设，结果可能与更早的实际持仓不一致。`"
    />
    <AdminLedgerTable live-history title="开平仓记录" :columns="columns" :filters="filters" :load-page="loadPage">
      <template #column-entryPrice="scope">
        <span :title="tradeHistoryExactValue(scope.row.entryPrice)">{{ historyPrice(scope.row, scope.row.entryPrice) }}</span>
      </template>
      <template #column-closePrice="scope">
        <span :title="tradeHistoryExactValue(scope.row.closePrice)">{{ historyPrice(scope.row, scope.row.closePrice) }}</span>
      </template>
      <template #column-commission="scope">
        <span :title="tradeHistoryExactValue(scope.row.commission)">{{ formatTradeHistoryCommission(scope.row.commission) }}</span>
      </template>
      <template #column-realizedPnl="scope">
        <span :title="tradeHistoryExactValue(scope.row.realizedPnl)">{{ formatTradeHistoryPnl(scope.row.realizedPnl) }}</span>
      </template>
      <template #column-direction="scope">
        <div class="table-dict">
          <dict-tag v-if="scope.row.direction === 'LONG' || scope.row.direction === 'SHORT'" :options="quant_position_direction" :value="scope.row.direction" />
          <el-tag v-else type="warning">方向待核实</el-tag>
          <el-tag v-if="scope.row.status === 'PARTIAL'" class="inferred-tag" type="info">部分平仓</el-tag>
          <el-tag v-else-if="scope.row.status === 'OPEN'" class="inferred-tag" type="success">持仓中</el-tag>
          <el-tag v-else-if="scope.row.status === 'RECONCILE_REQUIRED'" class="inferred-tag" type="danger">待核实</el-tag>
          <el-tag v-if="scope.row.reconstructionSource === 'INFERRED'" class="inferred-tag" type="warning">推断</el-tag>
        </div>
      </template>
    </AdminLedgerTable>
  </div>
</template>
<script lang="ts" setup>
import { listTradeHistory } from '@/api/quant/trade-history';
import { listStrategies } from '@/api/quant';
import { buildOpeningStrategyOptions, openingStrategyOptions } from './opening-strategy-filter';
import { ensureQuantSymbolTickSizes } from '../components/price-format';
import { formatTradeHistoryPrice, formatTradeHistoryPnl, formatTradeHistoryCommission, tradeHistoryExactValue } from './trade-history-precision';
import AdminLedgerTable from '../components/AdminLedgerTable.vue';
import { displayDecimal } from '../components/ledger-display';
import { formatQuantTime } from '@/utils/quant-time';
import { useCredentialOptions } from '../components/useCredentialOptions';
import { useDict } from '@/utils/dict';

const { credentialFilter, accountRunMode } = useCredentialOptions();
// Symbol metadata is reactive and shared; do not block the first history page or refetch per row.
onMounted(() => void ensureQuantSymbolTickSizes().catch(() => undefined));
const historyPrice = (row: Record<string, unknown>, value: unknown) =>
  formatTradeHistoryPrice(typeof row.symbol === 'string' ? row.symbol : undefined, accountRunMode(row.credentialId), value);
const strategyOptions = ref(openingStrategyOptions());
const strategyOptionsLoading = ref(false);
const strategyOptionsError = ref('');
const loadStrategyOptions = async (visible: boolean) => {
  if (!visible || strategyOptionsLoading.value) return;
  strategyOptionsLoading.value = true;
  strategyOptionsError.value = '';
  try {
    strategyOptions.value = await buildOpeningStrategyOptions(listStrategies);
  } catch {
    strategyOptionsError.value = '策略列表加载失败，请重新打开下拉重试';
  } finally {
    strategyOptionsLoading.value = false;
  }
};
const { quant_position_direction } = toRefs<any>(useDict('quant_position_direction'));
const incompleteCount = ref(0);
const inferredCount = ref(0);
const decimal = (value: unknown) => (value == null ? '—' : displayDecimal(value));
const fixedAmount = (value: unknown) => {
  if (value == null) return '—';
  const formatted = displayDecimal(value, 2);
  if (!/^[+-]?\d+(?:\.\d+)?$/.test(formatted)) return formatted;
  return formatted.includes('.') ? formatted.padEnd(formatted.indexOf('.') + 3, '0') : `${formatted}.00`;
};
const time = formatQuantTime;
const balance = (value: unknown, checkedAt: unknown, captureSource: unknown, responseReceivedAt: unknown) => {
  if (value == null) return '—';
  const source = String(captureSource || '').includes('REST') ? 'REST快照' : '账户快照';
  const timeLabel = responseReceivedAt ? '响应到达' : '记录时间';
  const checked = checkedAt ? `（${source}；${timeLabel}：${time(checkedAt)}）` : `（${source}；时间未知）`;
  return `${fixedAmount(value)}${checked}`;
};
const closingBalance = (row: Record<string, unknown>, value: unknown) =>
  row.status === 'CLOSED'
    ? balance(
        value,
        row.closingEquityCapturedAt ?? row.closingEquityAt,
        row.closingEquityCaptureSource,
        row.closingEquityResponseReceivedAt
      )
    : '—';
const centered = { align: 'center' as const, headerAlign: 'center' as const };
const columns = [
  { prop: 'accountName', label: '客户名称', ...centered, width: 120 },
  { prop: 'symbol', label: '交易对', ...centered, minWidth: 100 },
  { prop: 'strategyName', label: '运行策略', ...centered, minWidth: 200, formatter: (row: Record<string, unknown>) => typeof row.strategyName === 'string' && row.strategyName.trim() ? row.strategyName : '待核实' },
  /*{ prop: 'direction', label: '开仓方向', ...centered, width: 120 },*/
  { prop: 'entryPrice', label: '开仓价(U)', ...centered, width: 100,formatter: (row: Record<string, unknown>) => historyPrice(row, row.entryPrice) },
  { prop: 'openingNotional', label: '开仓名义金额(U)', ...centered, formatter: (row: Record<string, unknown>) => decimal(row.openingNotional) },
  /*{
    prop: 'leverage',
    label: '杠杆',
    width: 80,
    ...centered,
    formatter: (row: Record<string, unknown>) => (row.leverage == null ? '—' : `${row.leverage}x`)
  },*/
  /*{ prop: 'openingBalance', label: '开仓余额U（核实时间）', ...centered, width: 230, formatter: (row: Record<string, unknown>) => balance(row.openingBalance, row.openingBalanceAt) },*/
  { prop: 'openedAt', label: '开仓时间', ...centered, width: 160, sortable: 'custom' as const, formatter: (row: Record<string, unknown>) => time(row.openedAt) },
  { prop: 'closePrice', label: '平仓价(U)', ...centered, width: 100,formatter: (row: Record<string, unknown>) => historyPrice(row, row.closePrice) },
  { prop: 'commission', label: '手续费(U)', ...centered, width: 100, formatter: (row: Record<string, unknown>) => formatTradeHistoryCommission(row.commission) },
  { prop: 'realizedPnl', label: '盈亏(U)', ...centered, width: 80,formatter: (row: Record<string, unknown>) => formatTradeHistoryPnl(row.realizedPnl) },
  { prop: 'closingEquity', label: '账户权益(U)', ...centered, width: 240, formatter: (row: Record<string, unknown>) => closingBalance(row, row.closingEquity) },
  { prop: 'walletBalance', label: '钱包余额(U)', ...centered, width: 180, formatter: (row: Record<string, unknown>) => closingBalance(row, row.walletBalance) },
  /*{ prop: 'unrealizedPnl', label: '未实现盈亏', ...centered, width: 120, formatter: (row: Record<string, unknown>) => fixedAmount(row.unrealizedPnl) },*/
  /*{ prop: 'closingBalance', label: '平仓余额U（核实时间）', ...centered, width: 230, formatter: (row: Record<string, unknown>) => balance(row.closingBalance, row.closingBalanceAt) },*/
  { prop: 'closedAt', label: '平仓成交时间', ...centered, width: 160, sortable: 'custom' as const, formatter: (row: Record<string, unknown>) => time(row.closeEventTime ?? row.closedAt) }
];
const filters = computed(() => [
  { ...credentialFilter.value, label: '客户名称', placeholder: '全部客户' },
  { key: 'symbol', label: '交易对', placeholder: '例如 BTCUSDT' },
  {
    key: 'openingStrategy', label: '运行策略', type: 'select' as const, placeholder: '全部策略', filterable: true,
    options: strategyOptions.value, loading: strategyOptionsLoading.value, error: strategyOptionsError.value,
    onVisibleChange: loadStrategyOptions
  },
  { key: 'from', label: '开仓开始日期', placeholder: 'yyyy-MM-dd' },
  { key: 'to', label: '开仓结束日期', placeholder: 'yyyy-MM-dd' }
]);
let historyGeneration = 0;
const loadPage = async (query: PageQuery & Record<string, string | number | undefined>) => {
  const current = ++historyGeneration;
  const result = await listTradeHistory({ ...query });
  if (current === historyGeneration) {
    incompleteCount.value = result.data?.incompleteCount || 0;
    inferredCount.value = result.data?.inferredCount || 0;
  }
  return result;
};
</script>
<style scoped>
.history-note {
  margin: 8px;
}
.inferred-tag {
  margin-left: 6px;
}
.table-dict{
  display: flex;
  align-items: flex-end;
}
</style>
