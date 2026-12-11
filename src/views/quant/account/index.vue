<template>
  <div class="p-2 app-container quant-account-page">
    <el-card class="search-panel" shadow="hover">
      <template #header>
        <div class="panel-heading">
          <div>
            <span class="panel-kicker">Account Monitor</span>
            <h3>账户资金</h3>
            <p>读取 Binance USDⓈ-M 账户、持仓、委托和成交数据。</p>
          </div>
        </div>
      </template>
      <el-form :inline="true" class="query-form">
        <el-form-item label="交易账户">
          <el-select v-model="credentialId" filterable placeholder="请选择交易账户" @change="refresh">
            <el-option
              v-for="credential in credentials"
              :key="credential.id"
              :label="`${credential.accountName}（${credential.userName || credential.userId}）`"
              :value="credential.id"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="交易对">
          <el-input v-model="symbol" clearable placeholder="可选，例如 BTCUSDT" @keyup.enter="refresh" />
        </el-form-item>
        <el-form-item v-if="activeTab === 'trades'" label="成交方向">
          <el-select v-model="tradeSide" clearable placeholder="请选择">
            <el-option label="买入" value="BUY" />
            <el-option label="卖出" value="SELL" />
          </el-select>
        </el-form-item>
        <el-form-item v-if="activeTab === 'trades'" :label="'成交日期（' + getQuantTimeZone() + '）'">
          <el-date-picker v-model="tradeTimeRange" range-separator="至" type="daterange" value-format="YYYY-MM-DD" />
        </el-form-item>
        <el-form-item>
          <el-button :disabled="!credentialId" :loading="loading" icon="Refresh" type="primary" @click="refresh">
            刷新
          </el-button>
        </el-form-item>
      </el-form>
    </el-card>

    <el-row :gutter="12" class="summary-row">
      <el-col v-for="item in summaryItems" :key="item.label" :lg="6" :sm="12" :xs="24">
        <el-card class="summary-card" shadow="hover">
          <span>{{ item.label }}</span>
          <strong>{{ item.value }}</strong>
        </el-card>
      </el-col>
    </el-row>

    <el-card class="table-panel" shadow="hover">
      <el-tabs v-model="activeTab" @tab-change="loadTab">
        <el-tab-pane label="当前持仓" name="positions">
          <el-table v-loading="loadingTab" :data="positions" border>
            <el-table-column align="center" label="序号" type="index" width="80" />
            <el-table-column label="客户名称" min-width="130">
              <template #default>{{ selectedCredential?.accountName || '-' }}</template>
            </el-table-column>
            <el-table-column label="交易对" min-width="150" prop="symbol" />
            <el-table-column label="方向" min-width="80">
              <template #default="scope"><dict-tag :options="quant_position_direction" :value="positionDirection(scope.row)" /></template>
            </el-table-column>
            <el-table-column label="持仓数量" min-width="100" prop="quantity" />
            <el-table-column label="开仓均价" min-width="100" prop="entryPrice"><template #default="scope">{{ formatQuantPrice(scope.row.symbol, scope.row.entryPrice) }}</template></el-table-column>
            <el-table-column label="标记价" min-width="100" prop="markPrice"><template #default="scope">{{ formatQuantPrice(scope.row.symbol, scope.row.markPrice) }}</template></el-table-column>
            <el-table-column label="未实现盈亏" min-width="100" prop="unrealizedPnl">
              <template #default="scope">
                {{ formatDecimal(scope.row.unrealizedPnl) }}
              </template>
            </el-table-column>
            <el-table-column label="收益率" min-width="100">
              <template #default="scope">{{ formatRoi(scope.row.unrealizedPnl, scope.row.margin) }}</template>
            </el-table-column>
            <el-table-column label="杠杆" min-width="80" prop="leverage" />
            <el-table-column label="保证金" min-width="100" prop="margin" />
            <el-table-column label="强平价" min-width="100" prop="liquidationPrice"><template #default="scope">{{ formatQuantPrice(scope.row.symbol, scope.row.liquidationPrice) }}</template></el-table-column>
            <el-table-column label="止盈价" min-width="100" prop="takeProfitPrice"><template #default="scope">{{ formatQuantPrice(scope.row.symbol, scope.row.takeProfitPrice) }}</template></el-table-column>
            <el-table-column label="止损价" min-width="100" prop="stopLossPrice"><template #default="scope">{{ formatQuantPrice(scope.row.symbol, scope.row.stopLossPrice) }}</template></el-table-column>
            <el-table-column fixed="right" label="操作" width="100">
              <template #default="scope">
                <el-button link type="danger" @click="openClose(scope.row as PositionSnapshot)">平仓</el-button>
              </template>
            </el-table-column>
          </el-table>
        </el-tab-pane>
        <el-tab-pane label="当前委托" name="orders">
          <el-table v-loading="loadingTab" :data="orders" border>
            <el-table-column align="center" label="序号" type="index" width="80" />
            <el-table-column label="客户名称" min-width="130">
              <template #default>{{ selectedCredential?.accountName || '-' }}</template>
            </el-table-column>
            <el-table-column label="交易对" min-width="150" prop="symbol" />
            <el-table-column label="订单 ID" min-width="150" prop="orderId" />
            <el-table-column label="方向" min-width="80" prop="side" />
            <el-table-column label="持仓数量" min-width="100" prop="originalQuantity" />
            <el-table-column label="开仓均价" min-width="100">-</el-table-column>
            <el-table-column label="委托价格" min-width="100" prop="price"><template #default="scope">{{ formatQuantPrice(scope.row.symbol, scope.row.price) }}</template></el-table-column>
            <el-table-column align="center" label="委托时间" width="220"><template #default="scope">{{ formatQuantTime(scope.row.updateTime) }}</template></el-table-column>
            <el-table-column fixed="right" label="操作" width="100">
              <template #default="scope">
                <el-button link type="danger" @click="submitCancel(scope.row as OrderSnapshot)">取消委托</el-button>
              </template>
            </el-table-column>
          </el-table>
        </el-tab-pane>
        <el-tab-pane label="成交记录" name="trades">
          <div class="table-toolbar">
            <el-button
              :disabled="!symbol.trim()"
              :loading="syncLoading"
              icon="Refresh"
              type="primary"
              @click="syncTradeRecords"
            >
              同步成交
            </el-button>
            <span v-if="!symbol.trim()" class="toolbar-tip">请先输入交易对，再同步成交记录</span>
          </div>
          <el-table v-loading="loadingTab" :data="trades" border>
            <el-table-column align="center" label="序号" type="index" width="80">
              <template #default="scope">
                <span>{{ (tradeQuery.pageNum - 1) * tradeQuery.pageSize + scope.$index + 1 }}</span>
              </template>
            </el-table-column>
            <el-table-column label="客户名称" min-width="130" prop="customerName" />
            <el-table-column label="交易对" min-width="130" prop="symbol" />
            <el-table-column label="成交方向" min-width="100" prop="side" />
            <el-table-column label="成交数量" min-width="110" prop="quantity" />
            <el-table-column label="成交价" min-width="110">
              <template #default="scope">{{ formatQuantPrice(scope.row.symbol, scope.row.price) }}</template>
            </el-table-column>
            <el-table-column label="成交金额" min-width="120">
              <template #default="scope">{{ formatAmount(scope.row.quantity, scope.row.price) }}</template>
            </el-table-column>
            <el-table-column label="手续费" min-width="100" prop="commission" />
            <el-table-column label="已实现盈亏" min-width="100" prop="realizedPnl" />
            <el-table-column label="成交时间" min-width="180"><template #default="scope">{{ formatQuantTime(scope.row.tradeTime) }}</template></el-table-column>
          </el-table>
          <pagination
            v-show="tradesTotal > 0"
            v-model:limit="tradeQuery.pageSize"
            v-model:page="tradeQuery.pageNum"
            :total="tradesTotal"
            @pagination="loadTab"
          />
        </el-tab-pane>
      </el-tabs>
    </el-card>
    <el-dialog v-model="closeDialogVisible" title="平仓" width="460px">
      <el-form :model="closeForm" label-width="100px">
        <el-form-item label="交易对">
          <span>{{ closeForm.symbol }}</span>
        </el-form-item>
        <el-form-item label="持仓方向">
          <dict-tag :options="quant_position_direction" :value="closeForm.direction" />
        </el-form-item>
        <el-form-item label="平仓数量">
          <el-input v-model="closeForm.quantity" inputmode="decimal" placeholder="请输入平仓数量" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="closeDialogVisible = false">取消</el-button>
        <el-button :loading="closeLoading" type="danger" @click="submitClose">确认平仓</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script lang="ts" setup>
import { formatQuantTime, getQuantTimeZone } from '@/utils/quant-time';
import type { AccountSnapshot, CredentialVO, OrderSnapshot, PositionSnapshot, TradeRecord } from '@/api/quant/types';
import {
  cancelOrder,
  closePosition,
  getAccountSnapshot,
  listCredential,
  listOrders,
  listPositions,
  listTrades,
  syncTrades
} from '@/api/quant';
import { useDict } from '@/utils/dict';
import { ensureQuantSymbolTickSizes, formatQuantPrice } from '../components/price-format';

const { quant_position_direction } = toRefs<any>(useDict('quant_position_direction'));
const positionDirection = (item: { side?: string; quantity?: string | number }) =>
  item.side === 'BOTH' ? ((decimalParts(item.quantity)?.coefficient ?? 0n) < 0n ? 'SHORT' : 'LONG') : item.side;

const loading = ref(false);
const loadingTab = ref(false);
const credentials = ref<CredentialVO[]>([]);
const credentialId = ref<string>();
const selectedCredential = computed(() =>
  credentials.value.find(item => String(item.id) === String(credentialId.value))
);
const symbol = ref('');
const activeTab = ref('positions');
const account = ref<AccountSnapshot>();
const positions = ref<PositionSnapshot[]>([]);
const orders = ref<OrderSnapshot[]>([]);
const trades = ref<TradeRecord[]>([]);
const tradesTotal = ref(0);
const tradeQuery = reactive<PageQuery>({ pageNum: 1, pageSize: 10 });
const tradeSide = ref('');
const tradeTimeRange = ref<string[]>([]);
const syncLoading = ref(false);
const closeDialogVisible = ref(false);
const closeLoading = ref(false);
const closeForm = reactive({ symbol: '', positionSide: '', direction: '', side: '', quantity: '', maxQuantity: '' });

const decimalParts = (value: string | number | undefined): { coefficient: bigint; scale: number } | undefined => {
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
};

const formatParts = ({ coefficient, scale }: { coefficient: bigint; scale: number }) => {
  const negative = coefficient < 0n;
  const digits = (negative ? -coefficient : coefficient).toString().padStart(scale + 1, '0');
  const whole = scale ? digits.slice(0, -scale) : digits;
  const fraction = scale ? digits.slice(-scale).replace(/0+$/, '') : '';
  return `${negative ? '-' : ''}${whole}${fraction ? `.${fraction}` : ''}`;
};

const formatDecimal = (value: string | number | undefined) => {
  const parts = decimalParts(value);
  return parts ? formatParts(parts) : '-';
};

const formatAmount = (quantity: string | number, price: string | number) => {
  const left = decimalParts(quantity);
  const right = decimalParts(price);
  return left && right
    ? formatParts({ coefficient: left.coefficient * right.coefficient, scale: left.scale + right.scale })
    : '-';
};

const divideDecimal = (numerator: { coefficient: bigint; scale: number }, denominator: { coefficient: bigint; scale: number }, precision = 6) => {
  if (denominator.coefficient === 0n) return undefined;
  const negative = (numerator.coefficient < 0n) !== (denominator.coefficient < 0n);
  const top = (numerator.coefficient < 0n ? -numerator.coefficient : numerator.coefficient) * 10n ** BigInt(precision + denominator.scale);
  const bottom = (denominator.coefficient < 0n ? -denominator.coefficient : denominator.coefficient) * 10n ** BigInt(numerator.scale);
  let quotient = top / bottom;
  if ((top % bottom) * 2n >= bottom) quotient++;
  return { coefficient: negative ? -quotient : quotient, scale: precision };
};

const formatRoi = (pnl: string | number, margin: string | number) => {
  const numerator = decimalParts(pnl);
  const denominator = decimalParts(margin);
  if (!numerator || !denominator || denominator.coefficient === 0n) return '-';
  const roi = divideDecimal({ coefficient: numerator.coefficient * 100n, scale: numerator.scale }, denominator);
  return roi ? `${formatParts(roi)}%` : '-';
};

const summaryItems = computed(() => [
  { label: '总余额', value: formatDecimal(account.value?.walletBalance) },
  { label: '可用余额', value: formatDecimal(account.value?.availableBalance) },
  { label: '保证金余额', value: formatDecimal(account.value?.marginBalance) },
  { label: '未实现盈亏', value: formatDecimal(account.value?.unrealizedPnl) }
]);

const loadCredentials = async () => {
  const res = await listCredential({ pageNum: 1, pageSize: 100 });
  credentials.value = res.data?.rows || [];
  if (!credentialId.value && credentials.value.length > 0) {
    credentialId.value = credentials.value[0].id as string;
  }
};

const loadTab = async () => {
  if (!credentialId.value) return;
  loadingTab.value = true;
  try {
    if (activeTab.value === 'positions')
      positions.value = (await listPositions(credentialId.value, symbol.value)).data || [];
    if (activeTab.value === 'orders') orders.value = (await listOrders(credentialId.value, symbol.value)).data || [];
    if (activeTab.value === 'trades') {
      const result = await listTrades(credentialId.value, symbol.value.trim() || undefined, {
        ...tradeQuery,
        side: tradeSide.value || undefined,
        from: tradeTimeRange.value[0],
        to: tradeTimeRange.value[1]
      });
      trades.value = result.data?.rows || [];
      tradesTotal.value = result.data?.total || 0;
    }
    void ensureQuantSymbolTickSizes().catch(() => undefined);
  } finally {
    loadingTab.value = false;
  }
};

const refresh = async () => {
  if (!credentialId.value) return;
  loading.value = true;
  try {
    tradeQuery.pageNum = 1;
    account.value = (await getAccountSnapshot(credentialId.value)).data;
    await loadTab();
  } finally {
    loading.value = false;
  }
};

const syncTradeRecords = async () => {
  if (!credentialId.value || !symbol.value.trim()) return;
  syncLoading.value = true;
  try {
    await syncTrades(credentialId.value, symbol.value.trim());
    tradeQuery.pageNum = 1;
    await loadTab();
  } finally {
    syncLoading.value = false;
  }
};

const submitCancel = async (row: OrderSnapshot) => {
  if (!credentialId.value) return;
  await cancelOrder({
    credentialId: credentialId.value,
    symbol: row.symbol,
    orderId: row.orderId,
    clientOrderId: row.clientOrderId,
    idempotencyKey: crypto.randomUUID()
  });
  await loadTab();
};

const openClose = (row: PositionSnapshot) => {
  const quantity = decimalParts(row.quantity);
  if (!quantity || quantity.coefficient === 0n) return;
  const absoluteQuantity = formatParts({ ...quantity, coefficient: quantity.coefficient < 0n ? -quantity.coefficient : quantity.coefficient });
  closeForm.symbol = row.symbol;
  closeForm.positionSide = row.side;
  closeForm.direction = positionDirection(row) || '';
  closeForm.side = row.side === 'SHORT' ? 'BUY' : row.side === 'LONG' ? 'SELL' : quantity.coefficient < 0n ? 'BUY' : 'SELL';
  closeForm.quantity = absoluteQuantity;
  closeForm.maxQuantity = absoluteQuantity;
  closeDialogVisible.value = true;
};

const submitClose = async () => {
  const quantity = decimalParts(closeForm.quantity);
  const maximum = decimalParts(closeForm.maxQuantity);
  if (!credentialId.value || !quantity || quantity.coefficient <= 0n || !maximum) return;
  const exceedsMaximum = quantity.scale <= maximum.scale
    ? quantity.coefficient * 10n ** BigInt(maximum.scale - quantity.scale) > maximum.coefficient
    : quantity.coefficient > maximum.coefficient * 10n ** BigInt(quantity.scale - maximum.scale);
  if (exceedsMaximum) {
    ElMessage.warning('平仓数量不能超过当前持仓数量');
    return;
  }
  closeLoading.value = true;
  try {
    await closePosition({
      credentialId: String(credentialId.value),
      symbol: closeForm.symbol,
      side: closeForm.side,
      positionSide: closeForm.positionSide,
      quantity: formatParts(quantity),
      idempotencyKey: crypto.randomUUID()
    });
    closeDialogVisible.value = false;
    try {
      await syncTrades(credentialId.value, closeForm.symbol);
    } catch {
      ElMessage.warning('平仓请求已提交，成交记录同步失败，请稍后手动同步');
    }
    await refresh();
  } finally {
    closeLoading.value = false;
  }
};

onMounted(async () => {
  await loadCredentials();
  await refresh();
});
</script>

<style lang="scss" scoped>
@use '@/assets/styles/components/page-shell' as pageShell;

@include pageShell.table-crud-page;

.summary-row {
  margin: 12px 0;
}

.summary-card {
  span {
    display: block;
    color: var(--el-text-color-secondary);
  }

  strong {
    display: block;
    margin-top: 8px;
    font-size: 22px;
  }
}
</style>
