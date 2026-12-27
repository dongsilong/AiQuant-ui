import { compileTemplate, parse as parseSfc } from '@vue/compiler-sfc';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const readTerminalSource = () => readFileSync(fileURLToPath(new URL('../index.vue', import.meta.url)), 'utf8').replace(/\r\n/g, '\n');

function compiledTemplate() {
  const source = readTerminalSource();
  const { descriptor } = parseSfc(source);
  const result = compileTemplate({
    source: descriptor.template?.content || '',
    filename: 'src/views/quant/terminal/index.vue',
    id: 'terminal-template'
  });
  expect(result.errors).toEqual([]);
  return result.code;
}

describe('terminal slope telemetry sources', () => {
  it('renders display slope separately from the trading-decision slope and MA readiness', () => {
    const source = readTerminalSource();
    const template = compiledTemplate();
    expect(source).toContain('isDisplaySlopeFresh(scope.row as SlopeRow)');
    expect(source).toContain('displaySource === \'MARK\'');
    expect(source).toContain('决策 {{ scope.row.degrees.toFixed(2) }}°');
    expect(source).toContain('展示斜率等待');
    expect(source).toContain('决策斜率等待');
    expect(source).toContain('MA未就绪');
    expect(template).toContain('displayDegrees');
  });
});

it('shows MA Cross price difference instead of angle and never highlights an entry angle', () => {
  const source = readTerminalSource();
  expect(source).toContain("item.pluginCode === 'ma_cross_step'");
  expect(compiledTemplate()).toContain('均线偏离率');
  expect(compiledTemplate()).toContain('formatMaCrossRate');
  expect(source).toContain('原价差:');
  expect(compiledTemplate()).toContain('maCrossMovement');
  expect(source).toContain('if (slopeIsMaCross.value) return undefined;');
  expect(source).toContain("if (slopeIsMaCross.value) return '';");
  expect(source).toContain('!slopeIsMaCross.value && event.entryThreshold != null');
  expect(source).toContain('交叉独立决策');
  expect(source).toContain("event.displaySource === 'MARK') return;");
});

it('keeps cached slope values visible but muted during same-account reconnection', () => {
  const source = readTerminalSource();
  const template = compiledTemplate();
  expect(template).toContain('lastDisplay');
  expect(template).toContain('slope-cached-value');
  expect(source).toContain("clearSlopeSnapshot(row, 'CONNECTING', true, true)");
  expect(source).toContain("clearSlopeSnapshot(row, 'DISCONNECTED', false, true)");
  expect(source).toContain('closeSlopeStream(); // Never retain another account');
  expect(source).toContain('上次有效行情');
});

describe('strategy instance symbol link', () => {
  it('routes a symbol click through the existing K-line switch handler', () => {
    expect(compiledTemplate()).toContain('selectRowSymbol(item)');
  });

  it('routes a realtime slope symbol click through the K-line switch handler', () => {
    expect(compiledTemplate()).toContain('selectRowSymbol({ symbol: scope.row.symbol })');
  });
});

describe('terminal MA controls', () => {
  it('selects MA5, MA7, MA15, MA30 and MA60 through a multi-select dropdown', () => {
    const source = readTerminalSource();
    const template = compiledTemplate();
    expect(source).toContain('options: [5, 7, 15, 30, 60]');
    expect(source).toContain('defaultPeriods: [5, 7, 30]');
    expect(source).toContain('calcParams: [...maPeriods.value]');
    expect(source).toContain('function toggleMaPeriod(value: number)');
    expect(template).toContain('el-dropdown');
    expect(source).toContain(':hide-on-click="false"');
    expect(template).toContain('toggleMaPeriod');
    expect(template).toContain('indicator-dropdown-caret');
    expect(template).toContain('maPeriods');
  });
});

describe('terminal EMA controls', () => {
  it('selects EMA6, EMA12 and EMA20 through an independent dropdown', () => {
    const source = readTerminalSource();
    const template = compiledTemplate();
    expect(source).toContain('options: [6, 12, 20]');
    expect(source).toContain('defaultPeriods: [6, 12]');
    expect(source).toContain('calcParams: [...emaPeriods.value]');
    expect(source).toContain("!['MA', 'EMA'].includes(item.value)");
    expect(source).toContain('function toggleEmaPeriod(value: number)');
    expect(template).toContain('emaPeriodOptions');
    expect(template).toContain('toggleEmaPeriod');
    expect(template).toContain('emaPeriods');
  });
});

describe('terminal indicator button sizing', () => {
  it('uses one shared width for MA, EMA and other indicator buttons', () => {
    const source = readTerminalSource();
    expect(source.match(/class="indicator-button"/g)).toHaveLength(3);
    expect(source).toContain('.indicator-control :deep(.indicator-button)');
    expect(source).toContain('width: 48px;');
    expect(source).toContain('padding-right: 4px;');
    expect(source).toContain('padding-left: 4px;');
  });
});

describe('terminal indicator incremental updates', () => {
  it('rebuilds only the indicator whose settings changed', () => {
    const source = readTerminalSource();
    expect(source).toContain("chart.value.removeIndicator({ name });");
    expect(source).toContain("renderIndicator('MA');");
    expect(source).toContain("renderIndicator('EMA');");
    expect(source).toContain('renderIndicator(value);');
    expect(source).toContain("renderIndicator('MA');\n}\n\nfunction toggleEmaPeriod");
    expect(source).toContain("renderIndicator('EMA');\n}\n\nfunction toggleIndicator");
    const maToggle = source.slice(source.indexOf('function toggleMaPeriod'), source.indexOf('function toggleEmaPeriod'));
    const emaToggle = source.slice(source.indexOf('function toggleEmaPeriod'), source.indexOf('function toggleIndicator'));
    const otherToggle = source.slice(source.indexOf('function toggleIndicator'), source.indexOf('// ==================== 数据加载与处理逻辑'));
    expect(maToggle).toContain("renderIndicator('MA')");
    expect(emaToggle).toContain("renderIndicator('EMA')");
    expect(otherToggle).toContain('renderIndicator(value)');
    expect(maToggle + emaToggle + otherToggle).not.toContain('renderIndicators()');
  });
});

describe('terminal price-line overlay updates', () => {
  it('updates overlays by stable identity instead of recreating every line', () => {
    const source = readTerminalSource();
    expect(source).toContain('const overlayIds = new Map<string, string>();');
    expect(source).toContain('chart.value.overrideOverlay({ id, ...overlay });');
    expect(source).toContain('chart.value.removeOverlay({ id });');
    expect(source).toContain('`position:${item.symbol}:${item.side}:entry`');
    expect(source).toContain('`order:${item.symbol}:${item.orderId}`');
  });
});

describe('terminal EMA default initialization', () => {
  it('creates the default EMA directly when the chart is initialized', () => {
    const source = readTerminalSource();
    const initialization = source.slice(source.indexOf('function renderIndicators'), source.indexOf('function renderOverlays'));
    expect(initialization).toContain("name: 'EMA'");
    expect(initialization).toContain('calcParams: [...emaPeriods.value]');
    expect(initialization).toContain("paneId: 'candle_pane'");
    expect(initialization).not.toContain("renderIndicator('EMA')");
  });
});

describe('terminal indicator initialization configuration', () => {
  it('supports independent enabled flags for MA, EMA and BOLL', () => {
    const source = readTerminalSource();
    expect(source).toContain('ma: {\n    enabled: true');
    expect(source).toContain('ema: {\n    enabled: false');
    expect(source).toContain('const maEnabled = ref(indicatorConfig.ma.enabled)');
    expect(source).toContain('const emaEnabled = ref(indicatorConfig.ema.enabled)');
    expect(source).toContain('maEnabled.value && maPeriods.value.length');
    expect(source).toContain('emaEnabled.value && emaPeriods.value.length');
    expect(source).toContain('maEnabled.value = maPeriods.value.length > 0');
    expect(source).toContain('emaEnabled.value = emaPeriods.value.length > 0');
  });

  it('uses configured default periods and BOLL parameters on initial and incremental rendering', () => {
    const source = readTerminalSource();
    expect(source).toContain("enabled: true,\n    calcParams: [20, 2]");
    expect(source).toContain("ref<string[]>(indicatorConfig.boll.enabled ? ['BOLL'] : [])");
    expect(source.match(/calcParams: \[\.\.\.indicatorConfig\.boll\.calcParams\]/g)).toHaveLength(2);
    expect(source).toContain('ref<number[]>([...indicatorConfig.ma.defaultPeriods])');
    expect(source).toContain('ref<number[]>([...indicatorConfig.ema.defaultPeriods])');
  });
});

describe('foreground-only terminal refresh', () => {
  const source = readTerminalSource();

  it('releases streams, reads and timers when the terminal is hidden or deactivated', () => {
    const sync = source.slice(source.indexOf('function syncTerminalForeground()'), source.indexOf('onMounted(() =>', source.indexOf('function syncTerminalForeground()')));
    expect(sync).toContain('terminalActive && !document.hidden');
    expect(sync).toContain('dataRequestController?.abort()');
    expect(sync).toContain('closeMarketStream()');
    expect(sync).toContain('accountStream?.close()');
    expect(sync).toContain('closeSlopeStream(false)');
    expect(sync).toContain('clearDeferredPositionRetry()');
    expect(source).toContain("document.addEventListener('visibilitychange', syncTerminalForeground)");
    expect(source).toContain('if (!terminalForeground || !id || !accountSnapshotAvailable.value || positionReconcileRunning) return');
  });

  it('retains the same verified account display without making stale positions actionable', () => {
    expect(source).toContain('loadedAccountKey === accountKey');
    expect(source).toContain('if (!keepAccount) {\n    positions.value = [];');
    expect(source).toContain('if (!accountSnapshotAvailable.value) return;\n  const position');
    expect(compiledTemplate()).toContain('!_ctx.accountSnapshotAvailable');
  });
});

it('resumes a cached terminal without full reload or clearing cached data', () => {
  const source = readTerminalSource();
  const resume = source.slice(source.indexOf('async function resumeCachedTerminal'), source.indexOf('function syncTerminalForeground'));
  expect(source).toContain('void resumeCachedTerminal()');
  expect(resume).toContain('resumeKlineLimit');
  expect(resume).toContain('mergeResumedKlines');
  expect(resume).toContain('accountSnapshotAvailable.value = false');
  expect(resume).toContain('loadAccountData(id, generation, signal, true, false)');
  expect(resume).not.toContain('tradeQuery.pageNum = 1');
  expect(resume).not.toContain('positions.value = []');
  expect(resume).not.toContain('chartLoading.value = true');
});


it('keeps cached funds and chart rendering stable during background verification', () => {
  const source = readTerminalSource();
  const resume = source.slice(source.indexOf('async function resumeCachedTerminal'), source.indexOf('function syncTerminalForeground'));
  expect(source).toContain('cachedFunds.value = { pnl: currentUnrealizedPnl.value');
  expect(source).toContain('displayAccountEquity');
  expect(source).toContain('后台同步中，显示上次确认数据');
  expect(source).toContain('protectionRechecking.value = true');
  expect(resume).not.toContain('renderChart();');
  expect(resume).toContain('updateChartBar(bars[tail])');
  expect(resume).toContain('chart.value?.resetData()');
  expect(source).toContain('.quant-terminal-page { animation: none !important; }');
  expect(compiledTemplate()).toContain('!_ctx.accountSnapshotAvailable');
});


describe('shared account snapshot ordering', () => {
  it('fences every REST and initial SSE position read with one shared acceptance clock', () => {
    const source = readTerminalSource();
    for (const name of ['armAccountHydration', 'refreshPositionsAfterAccountReconnect', 'connectAccountStream', 'loadAccountData', 'waitForPositionClosed', 'reconcilePositionsFromExchange']) {
      const begin = source.indexOf(`function ${name}(`);
      expect(begin).toBeGreaterThan(-1);
      const next = source.indexOf('\n}', begin);
      const body = source.slice(begin, next);
      expect(body, name).toContain('positionReads.begin()');
      expect(body, name).toContain('positionReads.accept(');
    }
  });
  it('holds the account refresh guard until the position and balance reads settle independently', () => {
    const source = readTerminalSource();
    const begin = source.indexOf('async function loadAccountData(');
    const body = source.slice(begin, source.indexOf('\n}', begin));
    expect(body).toContain('await Promise.allSettled([positionRead, balanceRead])');
  });
});


it('keeps same-account verified funds visible while a manual refresh re-verifies strictly, but clears another account', () => {
  const source = readTerminalSource();
  const begin = source.indexOf('async function loadData()');
  const body = source.slice(begin, source.indexOf('\n}', begin));
  expect(body).toContain('cachedFunds.value = keepAccount');
  expect(body).toContain('accountSyncPending.value = !!cachedFunds.value');
  expect(body).toContain('protectionRechecking.value = keepAccount');
  expect(body).toContain('accountSnapshotAvailable.value = false');
  expect(source).toContain("'条件单（待核实）'");
});


describe('terminal table horizontal scrolling', () => {
  it('keeps the real Element Plus scrollbar visible on all three ledger tabs, without affecting the slope table', () => {
    const source = readTerminalSource();
    const { descriptor } = parseSfc(source);
    const ledger = descriptor.template?.content?.split('class="table-card"')[1]?.split('</el-card>')[0] || '';
    // A pane-level HTML align=center inherits -webkit-center into the Element Plus
    // scrollbar track and offsets its block thumb by half the available travel.
    // Column alignment stays local to el-table-column.
    expect(ledger).toContain('<el-tab-pane label="当前持仓" name="positions">');
    expect(ledger).not.toMatch(/<el-tab-pane[^>]*align=/);
    expect(ledger).toContain('label="方向" width="80" align="center"');
    expect(ledger.match(/class="terminal-data-table"/g)).toHaveLength(3);
    expect(ledger.match(/scrollbar-always-on/g)).toHaveLength(3);
    expect(source).toContain('.terminal-data-table.el-table--scrollable-x .el-table__body-wrapper .el-scrollbar__view');
    expect(source).toContain('padding-bottom: 10px');
    expect(compiledTemplate()).toContain('scrollbar-always-on');
  });
});

it('labels unattributed peaks as observations and hydrates plain snapshots without copying a ladder identity', () => {
  const source = readTerminalSource();
  expect(compiledTemplate()).toContain('本次观察');
  expect(source).toContain('positionObservationPeakKey(credentialId.value, item)');
  expect(source).toContain('seedPositionObservationPeaks(positionReturnRatePeaks.value');
  expect(source).not.toContain('retainVerifiedPositionLadders');
  expect(source).toContain('position.ladder === undefined');
});

it('invalidates browser observations and stale market samples when the market stream alone disconnects', () => {
  const source = readTerminalSource();
  const close = source.slice(source.indexOf('function closeMarketStream()'), source.indexOf('function scheduleAccountHydration'));
  const reconnect = source.slice(source.indexOf('const reconnect = () => {'), source.indexOf('for (let start = 0;'));
  expect(close).not.toContain('positionReturnRatePeaks.value = new Map()');
  expect(reconnect).toContain('positionReturnRatePeaks.value = new Map()');
  expect(reconnect).toContain('positionMarketMarks.value = new Map()');
  expect(reconnect).toContain("markPrice: ''");
  expect(reconnect).toContain("streamStatus.value = 'DISCONNECTED'");
  expect(reconnect).toContain('closeMarketStream()');
  expect(source).toContain('positionObservationPeak(metrics.returnRate, observedPeak)');
});
