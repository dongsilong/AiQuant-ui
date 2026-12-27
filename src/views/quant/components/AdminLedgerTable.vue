<template>
  <div class="p-2 app-container quant-ledger-page">
    <div v-if="filters?.length" class="search-wrap">
      <el-card class="search-panel" shadow="hover">
        <template #header>
          <div class="panel-heading"><h3>筛选条件</h3></div>
        </template>
        <el-form :inline="true" class="query-form" @submit.prevent="handleQuery">
          <el-form-item v-for="filter in filters" :key="filter.key" :label="filter.label" :error="filter.error">
            <el-select
              v-if="filter.type === 'select'"
              v-model="query[filter.key]"
              clearable
              :filterable="filter.filterable"
              :loading="filter.loading"
              :placeholder="filter.placeholder || '请选择'"
              @visible-change="filter.onVisibleChange?.($event)"
            >
              <el-option
                v-for="option in filter.options || []"
                :key="option.value"
                :label="option.label"
                :value="option.value"
              />
            </el-select>
            <el-date-picker
              v-else-if="filter.type === 'daterange'"
              v-model="dateRanges[filter.key]"
              type="datetimerange"
              value-format="YYYY-MM-DD HH:mm:ss"
              start-placeholder="默认最近24小时"
              end-placeholder="当前时间"
              clearable
            />
            <el-input
              v-else
              v-model="query[filter.key]"
              clearable
              :placeholder="filter.placeholder || `请输入${filter.label}`"
              @keyup.enter="handleQuery"
            />
          </el-form-item>
          <el-form-item>
            <el-button icon="Search" type="primary" @click="handleQuery">查询</el-button>
            <el-button icon="Refresh" @click="resetQuery">重置</el-button>
          </el-form-item>
        </el-form>
      </el-card>
    </div>
    <el-card class="table-panel" shadow="hover">
      <template #header>
        <div class="toolbar-shell">
          <div class="table-heading">
            <span class="panel-kicker">Quant Ledger</span>
            <h3>{{ title }}</h3>
          </div>
          <div class="toolbar-actions">
            <span v-if="liveHistory" role="status">{{ liveStatus }}</span>
            <el-button :loading="loading" icon="Refresh" plain type="primary" @click="load()">刷新</el-button>
          </div>
        </div>
      </template>
      <el-alert v-if="loadError" :title="loadError" type="warning" :closable="false" show-icon />
      <el-table v-loading="loading" class="data-table" :data="rows" border @sort-change="handleSortChange">
        <el-table-column type="index" label="序号" width="80" align="center">
          <template #default="scope">{{ (query.pageNum - 1) * query.pageSize + scope.$index + 1 }}</template>
        </el-table-column>
        <el-table-column
          v-for="column in columns"
          :key="column.prop"
          :label="column.label"
          :align="column.align"
          :header-align="column.headerAlign"
          :min-width="column.width || 140"
          :prop="column.prop"
          :sortable="column.sortable"
          :sort-orders="['ascending', 'descending']"
          show-overflow-tooltip
        >
          <template #default="scope">
            <slot :name="`column-${column.prop}`" :row="scope.row">
              {{ formatCell(scope.row, column) }}
            </slot>
          </template>
        </el-table-column>
        <el-table-column v-if="detail" fixed="right" label="详情" width="80" align="center" header-align="center">
          <template #default="scope">
            <el-button link type="primary" @click="showDetail(scope.row)">查看</el-button>
          </template>
        </el-table-column>
      </el-table>
      <pagination
        v-show="total > 0"
        v-model:limit="query.pageSize"
        v-model:page="query.pageNum"
        :total="total"
        @pagination="load()"
      />
    </el-card>
    <el-dialog v-model="detailVisible" append-to-body title="记录详情" width="760px">
      <pre class="detail-json">{{ detailText }}</pre>
    </el-dialog>
  </div>
</template>
<script lang="ts" setup>
import type { PageResult } from '@/api/types';
import { useLedgerLiveRefresh } from './use-ledger-live-refresh';
import { formatQuantApiTime, getQuantTimeZone, isQuantTimeField } from '@/utils/quant-time';

type LedgerRow = Record<string, unknown> & { id?: string | number };
type LedgerColumn = { prop: string; label: string; width?: number; sortable?: boolean | 'custom'; align?: 'left' | 'center' | 'right'; headerAlign?: 'left' | 'center' | 'right'; formatter?: (row: LedgerRow) => string };
type LedgerFilter = {
  key: string;
  label: string;
  type?: 'input' | 'select' | 'daterange';
  startKey?: string;
  endKey?: string;
  placeholder?: string;
  options?: Array<{ label: string; value: string }>;
  filterable?: boolean;
  loading?: boolean;
  error?: string;
  onVisibleChange?: (visible: boolean) => void;
};

const props = defineProps<{
  title: string;
  columns: LedgerColumn[];
  loadPage: (query: PageQuery & Record<string, string | number | undefined>, automatic?: boolean) => Promise<{ data?: PageResult<unknown> }>;
  filters?: LedgerFilter[];
  detail?: boolean;
  liveHistory?: boolean;
}>();
const loading = ref(false);
const loadError = ref('');
const rows = ref<LedgerRow[]>([]);
const total = ref(0);
const query = reactive<PageQuery & Record<string, string | number | undefined>>({ pageNum: 1, pageSize: 10 });
const dateRanges = reactive<Record<string, [string, string] | null>>({});
const detailVisible = ref(false);
const detailText = ref('');
const filters = computed(() => props.filters || []);
const applied = ref<{ pageNum: number; pageSize: number } & Record<string, string | number | undefined>>();
let generation = 0;
let catchUp = false;
let successfulQueryKey: string | undefined;
let successfulScopeKey: string | undefined;
const load = async (automatic = false) => {
  if (automatic && !applied.value) return;
  if (automatic && loading.value) {
    catchUp = true;
    return;
  }
  const current = ++generation;
  if (!automatic) {
    loading.value = true;
    for (const filter of filters.value.filter(filter => filter.type === 'daterange')) {
      query[filter.startKey || 'startTime'] = dateRanges[filter.key]?.[0];
      query[filter.endKey || 'endTime'] = dateRanges[filter.key]?.[1];
    }
    applied.value = { ...query };
  }
  const requested = { ...(applied.value || query) };
  // oxlint-disable-next-line unicorn/no-array-sort -- 仅排序新建临时数组，兼容旧版浏览器
  const entries = Object.entries(requested).filter(([, value]) => value !== undefined).sort(([a], [b]) => a.localeCompare(b));
  const key = JSON.stringify(entries);
  const scopeKey = JSON.stringify(entries.filter(([name]) => name !== 'pageNum' && name !== 'pageSize'));
  if (successfulQueryKey !== key) {
    successfulQueryKey = undefined;
    rows.value = [];
  }
  // Keep the last known count while changing pages; zero makes el-pagination clamp to page 1.
  if (successfulScopeKey !== scopeKey) {
    successfulScopeKey = undefined;
    total.value = 0;
  }
  try {
    const result = await props.loadPage(requested, automatic);
    if (current !== generation) return;
    rows.value = (result.data?.rows || []) as LedgerRow[];
    total.value = result.data?.total || 0;
    successfulQueryKey = key;
    successfulScopeKey = scopeKey;
    loadError.value = '';
  } catch {
    if (current !== generation) return;
    loadError.value = successfulQueryKey === key
      ? '刷新失败，显示上次查询结果'
      : '查询失败，请刷新重试';
  } finally {
    if (current === generation) {
      loading.value = false;
      if (catchUp) {
        catchUp = false;
        if (!document.hidden) void load(true).catch(() => undefined);
      }
    }
  }
};
onDeactivated(() => { catchUp = false; });
onBeforeUnmount(() => { catchUp = false; });
const liveStatus = useLedgerLiveRefresh(props.liveHistory ? 'trade-history' : undefined,
  computed(() => applied.value?.credentialId), () => load(true));
const handleSortChange = ({ prop, order }: { prop: string | null; order: 'ascending' | 'descending' | null }) => {
  if (order) {
    query.sortField = prop || undefined;
    query.sortOrder = order === 'ascending' ? 'ASC' : 'DESC';
  } else {
    delete query.sortField;
    delete query.sortOrder;
  }
  query.pageNum = 1;
  load();
};
const handleQuery = () => {
  query.pageNum = 1;
  load();
};
const resetQuery = () => {
  filters.value.forEach(filter => {
    delete query[filter.key];
    delete dateRanges[filter.key];
  });
  handleQuery();
};
const formatCell = (row: LedgerRow, column: LedgerColumn) =>
  column.formatter
    ? column.formatter(row)
    : isQuantTimeField(column.prop)
      ? formatQuantApiTime(column.prop, row[column.prop])
      : String(row[column.prop] ?? '-');
const formatDetail = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(formatDetail);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [
    key,
    isQuantTimeField(key) ? formatQuantApiTime(key, item) : formatDetail(item)
  ]));
};
const showDetail = (row: LedgerRow) => {
  detailText.value = JSON.stringify(formatDetail(row), null, 2);
  detailVisible.value = true;
};
onMounted(load);
defineExpose({ load });
</script>
<style lang="scss" scoped>
@use '@/assets/styles/components/page-shell' as pageShell;

@include pageShell.table-crud-page;

.detail-json {
  max-height: 55vh;
  margin: 0;
  overflow: auto;
  white-space: pre-wrap;
  word-break: break-word;
}
</style>
