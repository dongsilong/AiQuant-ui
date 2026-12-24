import { parse } from '@vue/compiler-sfc';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';
import { createSnapshotFence, readTerminalPages, maCrossCandleOpen, maCrossWindow, maCrossReading, maCrossMovement } from '../terminal-data';

// Execute actual page handlers with isolated dependencies; no account or exchange requests.
function executeFunction(name: string, context: Record<string, any>) {
  const source = readFileSync(fileURLToPath(new URL('../index.vue', import.meta.url)), 'utf8');
  const script = parse(source).descriptor.scriptSetup!.content;
  const ast = ts.createSourceFile('terminal.ts', script, ts.ScriptTarget.Latest, true);
  const handler = ast.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name)!;
  const code = ts.transpile(handler.getText(ast), { target: ts.ScriptTarget.ES2022 });
  return new Function('context', `with (context) { ${code}; return ${name}; }`)(context);
}

function setup() {
  const context: Record<string, any> = {
    symbol: { value: 'BTCUSDT' },
    interval: { value: '15m' },
    dataGeneration: 1,
    symbolRequest: 0,
    symbolSwitchController: undefined as AbortController | undefined,
    chartLoading: { value: false },
    chartDataSymbol: 'BTCUSDT',
    chartDataInterval: '15m',
    viewportSnapshot: undefined as any,
    initialRightGapApplied: false,
    selectedMarketRunMode: vi.fn(() => 'TESTNET'),
    listRealtimeKlines: vi.fn(async () => ({ data: [{ openTime: 'new' }] })),
    listSymbol: vi.fn(async () => ({ data: { rows: [{ id: '1', symbol: 'BRUSDT' }] } })),
    symbolOptions: { value: [] as any[] },
    symbolInfo: { value: undefined as any },
    klines: { value: [] as any[] },
    price: { value: undefined },
    ElMessage: { error: vi.fn() },
    queryError: (error: any, fallback: string) => error?.message || fallback,
    cacheQuantSymbolTickSize: vi.fn(),
    renderChart: vi.fn(),
    renderOverlays: vi.fn(),
    connect: vi.fn()
  };
  context.switchChartContext = executeFunction('switchChartContext', context);
  const select = executeFunction('selectRowSymbol', context);
  return { context, select };
}

function deferred() {
  let resolve!: (value: any) => void;
  const promise = new Promise<any>(done => {
    resolve = done;
  });
  return { promise, resolve };
}

function setupMarketLoad(pending: Promise<any>, initialKlines = [{ openTime: 'old' }]) {
  const context = {
    symbol: { value: 'BTCUSDT' },
    interval: { value: '15m' },
    dataGeneration: 1,
    symbolRequest: 0,
    selectedMarketRunMode: vi.fn(() => 'TESTNET'),
    listRealtimeKlines: vi.fn(() => pending),
    listSymbol: vi.fn(async () => ({ data: { rows: [] } })),
    chartLoading: { value: true },
    symbolInfo: { value: undefined as any },
    symbolOptions: { value: [] as any[] },
    klines: { value: initialKlines as any[] },
    cacheQuantSymbolTickSize: vi.fn(),
    ensureQuantSymbolTickSizes: vi.fn(async () => undefined),
    renderChart: vi.fn(),
    renderOverlays: vi.fn(),
    ElMessage: { error: vi.fn(), warning: vi.fn() },
    chartDataSymbol: 'BTCUSDT',
    chartDataInterval: '15m'
  };
  return { context, load: executeFunction('loadMarketData', context) };
}

function setupSlopePanel() {
  const context = {
    slopeLoadController: undefined as AbortController | undefined,
    slopeLoadGeneration: 0,
    slopePanelVisible: { value: false },
    slopeStrategyId: { value: undefined as string | undefined },
    strategyId: { value: 'filter-strategy' },
    strategies: { value: [{ id: 'first-strategy' }] },
    closeSlopeStream: vi.fn(),
    slopeRows: { value: [{ symbol: 'OLDUSDT' }] },
    slopeLoadError: { value: 'old error' },
    slopeSymbolErrors: { value: ['OLDUSDT'] },
    slopeLoading: { value: true },
    listStrategySymbols: vi.fn(async () => ({ data: [] })),
    connectSlopeStream: vi.fn()
  };
  return { context, open: executeFunction('openSlopePanel', context) };
}

function setupAccountRefresh(loading = false, activeTab = 'positions') {
  const context = {
    loading: { value: loading },
    accountRefreshPending: false,
    refreshRequest: 0,
    credentialId: { value: 'account' },
    dataRequestController: { signal: new AbortController().signal },
    dataGeneration: 1,
    loadAccountData: vi.fn(async () => true),
    loadMarketData: vi.fn(),
    connectAccountStream: vi.fn(),
    activeTab: { value: activeTab },
    loadOpenOrders: vi.fn(),
    loadTrades: vi.fn()
  };
  return { context, refresh: executeFunction('refreshAccountData', context) };
}

describe('terminal symbol switching', () => {
  it('does not let an older full-refresh market response overwrite a newer symbol selection', async () => {
    const first = deferred();
    const { context, load } = setupMarketLoad(first.promise);
    const pending = load('account', 1, new AbortController().signal);
    context.symbolRequest++;
    context.symbol.value = 'ETHUSDT';
    first.resolve({ data: [{ openTime: 'stale' }] });
    await expect(pending).resolves.toBe(false);
    expect(context.klines.value).toEqual([{ openTime: 'old' }]);
    expect(context.renderChart).not.toHaveBeenCalled();
    expect(context.chartLoading.value).toBe(true);
  });

  it('clears old candles when the current market refresh fails', async () => {
    const { context, load } = setupMarketLoad(Promise.reject(new Error('K-line request failed')));
    await expect(load('account', 1, new AbortController().signal)).resolves.toBe(true);
    expect(context.klines.value).toEqual([]);
    expect(context.ElMessage.error).toHaveBeenCalledWith(expect.stringContaining('BTCUSDT K线加载失败'));
    expect(context.renderChart).toHaveBeenCalledOnce();
  });

  it('does not reuse the strategy filter or first strategy as the explicit slope strategy', async () => {
    const { context, open } = setupSlopePanel();
    await open();
    expect(context.slopePanelVisible.value).toBe(true);
    expect(context.slopeStrategyId.value).toBeUndefined();
    expect(context.listStrategySymbols).not.toHaveBeenCalled();
  });

  it('refreshes account data without restarting market data or the account stream', async () => {
    const { context, refresh } = setupAccountRefresh(false, 'orders');
    await refresh();
    expect(context.loadAccountData).toHaveBeenCalledWith('account', 1, context.dataRequestController.signal, true);
    expect(context.loadOpenOrders).toHaveBeenCalledWith(true);
    expect(context.loadTrades).not.toHaveBeenCalled();
    expect(context.loadMarketData).not.toHaveBeenCalled();
    expect(context.connectAccountStream).not.toHaveBeenCalled();
    expect(context.loading.value).toBe(false);
  });

  it('queues an account refresh behind an active full refresh', async () => {
    const { context, refresh } = setupAccountRefresh(true);
    await refresh();
    expect(context.accountRefreshPending).toBe(true);
    expect(context.loadAccountData).not.toHaveBeenCalled();
    expect(context.loading.value).toBe(true);
  });

  it('queries the same environment as realtime subscriptions', async () => {
    const { context, select } = setup();
    await select({ symbol: 'BRUSDT' });
    expect(context.listRealtimeKlines).toHaveBeenCalledWith('BRUSDT', '15m', 1000, 'TESTNET', expect.any(AbortSignal));
    expect(context.symbol.value).toBe('BRUSDT');
    expect(context.renderChart).toHaveBeenCalledOnce();
  });

  it('does not let an older slow click override the latest selection', async () => {
    const { context, select } = setup();
    const first = deferred();
    context.listRealtimeKlines.mockImplementationOnce(() => first.promise);
    const pending = select({ symbol: 'BRUSDT' });
    await select({ symbol: 'ENAUSDT' });
    first.resolve({ data: [{ openTime: 'old' }] });
    await pending;
    expect(context.symbol.value).toBe('ENAUSDT');
    expect(context.klines.value).toEqual([{ openTime: 'new' }]);
  });

  it('retains the current chart and shows the cause when K-lines fail', async () => {
    const { context, select } = setup();
    context.listRealtimeKlines.mockRejectedValueOnce(new Error('系统接口请求超时'));
    await select({ symbol: 'BRUSDT' });
    expect(context.symbol.value).toBe('BTCUSDT');
    expect(context.renderChart).not.toHaveBeenCalled();
    expect(context.ElMessage.error).toHaveBeenCalledWith(expect.stringContaining('系统接口请求超时'));
  });

  it('does not require symbol metadata to display valid K-lines', async () => {
    const { context, select } = setup();
    context.listSymbol.mockRejectedValueOnce(new Error('metadata unavailable'));
    await select({ symbol: 'BRUSDT' });
    expect(context.symbol.value).toBe('BRUSDT');
    expect(context.renderChart).toHaveBeenCalledOnce();
  });

  it('discards an in-flight result when the account environment changes', async () => {
    const { context, select } = setup();
    const first = deferred();
    context.listRealtimeKlines.mockImplementationOnce(() => first.promise);
    const pending = select({ symbol: 'BRUSDT' });
    context.selectedMarketRunMode.mockReturnValue('LIVE');
    first.resolve({ data: [] });
    await pending;
    expect(context.symbol.value).toBe('BTCUSDT');
    expect(context.renderChart).not.toHaveBeenCalled();
  });

  it('cancels a pending switch when the user reselects the current symbol', async () => {
    const { context, select } = setup();
    const first = deferred();
    context.listRealtimeKlines.mockImplementationOnce(() => first.promise);
    const pending = select({ symbol: 'BRUSDT' });
    await select({ symbol: 'BTCUSDT' });
    first.resolve({ data: [] });
    await pending;
    expect(context.symbol.value).toBe('BTCUSDT');
    expect(context.renderChart).not.toHaveBeenCalled();
  });

  it('discards a result superseded by a page refresh', async () => {
    const { context, select } = setup();
    const first = deferred();
    context.listRealtimeKlines.mockImplementationOnce(() => first.promise);
    const pending = select({ symbol: 'BRUSDT' });
    context.dataGeneration++;
    first.resolve({ data: [] });
    await pending;
    expect(context.symbol.value).toBe('BTCUSDT');
  });
});

describe('MA Cross history window lifecycle', () => {
  it('reuses the verified window and discards a response after switching accounts', async () => {
    const open = Date.parse('2026-12-23T04:00:00Z');
    const history = Array.from({length:59}, (_, i) => ({
      openTime: new Date(open - (59-i)*900000).toISOString(), closeTime:'', closed:true,
      open:'100', high:'110', low:'90', close:'100', volume:'1'
    }));
    const pending = deferred();
    const context: Record<string, any> = {
      maCrossCandleOpen, maCrossWindow, maCrossReading, maCrossMovement, isSlopeFresh: (row: any) => row.slopeReady,
      selectedMarketRunMode: () => 'TESTNET', listRealtimeKlines: vi.fn(() => pending.promise)
    };
    for (const name of ['clearSlopeSnapshot','applyMaCrossReading','updateMaCrossReading']) {
      context[name] = executeFunction(name, context);
    }
    const row: any = {symbol:'BTCUSDT', interval:'15m', slopeReady:true, currentPrice:'112'};
    context.updateMaCrossReading(row, open);
    context.updateMaCrossReading(row, open);
    expect(context.listRealtimeKlines).toHaveBeenCalledOnce();
    expect(context.listRealtimeKlines).toHaveBeenCalledWith('BTCUSDT','15m',64,'TESTNET',expect.any(AbortSignal));
    const signal = row.maCrossRequest.signal;
    context.clearSlopeSnapshot(row,'CONNECTING',true);
    expect(signal.aborted).toBe(true);
    pending.resolve({data:history});
    await vi.waitFor(() => expect(row.maCrossWindow).toBeUndefined());
    expect(row.maCrossReading).toBeUndefined();
    const next = deferred();
    context.listRealtimeKlines.mockImplementation(() => next.promise);
    Object.assign(row,{slopeReady:true,currentPrice:'112'});
    context.updateMaCrossReading(row, open);
    next.resolve({data:history});
    await vi.waitFor(() => expect(row.maCrossReading?.difference).toBe('2.2'));
    context.clearSlopeSnapshot(row,'CONNECTING',true,true);
    Object.assign(row,{slopeReady:true,currentPrice:'100'});
    context.updateMaCrossReading(row, open+1000);
    expect(row.maCrossReading.difference).toBe('0');
    expect(row.maCrossMovement).toBeUndefined(); // reconnect must not compare with stale sample
    row.currentPrice = '112';
    context.updateMaCrossReading(row, open+2000);
    expect(row.maCrossMovement?.direction).toBe('UP');
    row.currentPrice = '106';
    context.updateMaCrossReading(row, open+3000);
    expect(row.maCrossMovement).toEqual({direction:'DOWN',label:'偏离率下降 · 两线收敛'});
    expect(context.listRealtimeKlines).toHaveBeenCalledTimes(2);
  });
});

describe('slope panel reconnect display', () => {
  it('retains the last valid observations without treating reconnect or stale data as live', () => {
    const context: Record<string, any> = { now: { value: 1000 }, compareDecimal: (a: string, b: string) => Number(a) > Number(b) ? 1 : 0 };
    for (const name of ['isSlopeFresh', 'isDisplaySlopeFresh', 'isSlopeDisplayFallbackFresh', 'isSlopeCached', 'rememberSlopeDisplay', 'clearSlopeSnapshot']) {
      context[name] = executeFunction(name, context);
    }
    const row: any = { status: 'CONNECTED', currentPrice: '100', degrees: 45, slopeReady: true, slopeReceivedAtLocal: 1000, slopeFreshForMillis: 1000, sequence: 7, instanceId: 'old' };
    context.rememberSlopeDisplay(row);
    expect(row.lastDisplay).toEqual({ price: '100', degrees: 45 });
    context.clearSlopeSnapshot(row, 'CONNECTING', true, true);
    expect(row.currentPrice).toBeUndefined();
    expect(row.sequence).toBeUndefined();
    expect(context.isSlopeFresh(row)).toBe(false);
    expect(context.isSlopeCached(row)).toBe(true);
    row.status = 'CONNECTED';
    context.rememberSlopeDisplay(row);
    expect(row.lastDisplay).toEqual({ price: '100', degrees: 45 });
    Object.assign(row, { displayCurrentPrice: '101', displayDegrees: 50, displayReceivedAtLocal: 1000, displayFreshForMillis: 1000 });
    context.rememberSlopeDisplay(row);
    expect(row.lastDisplay).toEqual({ price: '101', degrees: 50 });
    expect(context.isSlopeCached(row)).toBe(false);
    context.now.value = 2100;
    expect(context.isSlopeCached(row)).toBe(true);
    context.clearSlopeSnapshot(row, 'DISCONNECTED', false, true);
    expect(row.lastDisplay).toEqual({ price: '101', degrees: 50 });
    expect(context.isSlopeCached(row)).toBe(true);
    context.clearSlopeSnapshot(row, 'CONNECTING', true);
    expect(row.lastDisplay).toBeUndefined();
    expect(context.isSlopeCached(row)).toBe(false);
  });
});

describe('live protection projection', () => {
  it('applies a reconnected position snapshot before balances, and does not apply old-account balances', async () => {
    const cash = deferred(), position = deferred();
    const row = { symbol: 'ETHUSDT', ladder: { highestStep: 2 } };
    const context = { positionReads: createSnapshotFence(), accountReads: createSnapshotFence(), credentialId: { value: 'test' }, dataGeneration: 3, positionSnapshotRequest: 1,
      positionRevision: 5, accountRevision: 6, dataRequestController: new AbortController(), terminalForeground: true,
      account: { value: 'old' }, positions: { value: [] }, accountSnapshotAvailable: { value: false },
      positionEventChanges: new Map(), mergePositionSnapshots: (rows: any[]) => rows,
      getAccountSnapshot: vi.fn(() => cash.promise), listTerminalPositions: vi.fn(() => position.promise),
      clearDeferredPositionRetry: vi.fn(), renderOverlays: vi.fn(), connect: vi.fn(),
      loadProtectionOrders: vi.fn(), scheduleDeferredPositionRetry: vi.fn() };
    const refresh = executeFunction('refreshPositionsAfterAccountReconnect', context);
    const task = refresh();
    position.resolve({ data: [row] });
    await task;
    expect(context.positions.value).toEqual([row]);
    expect(context.account.value).toBe('old');
    expect(context.loadProtectionOrders).toHaveBeenCalledWith(true);
    context.dataGeneration++;
    cash.resolve({ data: 'discard' });
    await Promise.resolve(); await Promise.resolve();
    expect(context.account.value).toBe('old');
  });
});


describe('terminal display-only first paint', () => {
  function fixture() {
    const data = { account: { walletBalance: '100', availableBalance: '90', marginBalance: '100', unrealizedPnl: '0' },
      positions: [], verifiedAt: '2026-12-23T06:00:00Z', displayOnly: true };
    const context: Record<string, any> = { accountRevision: 0, positionRevision: 0,
      accountSnapshotAvailable: { value: false }, account: { value: undefined }, positions: { value: [] },
      cachedFunds: { value: undefined }, displayOnlySnapshot: { value: undefined }, accountSyncPending: { value: false },
      getTerminalDisplaySnapshot: vi.fn(async () => ({ data })), aggregateSnapshotPositionPnl: vi.fn(() => '0'),
      addDecimal: vi.fn(() => '100'), renderOverlays: vi.fn() };
    return { context, data, run: executeFunction('loadDisplayOnlySnapshot', context) };
  }
  it('renders last verified values without enabling close or replacing the strict read', async () => {
    const { context: c, data, run } = fixture();
    await run('1', new AbortController().signal, () => true);
    expect(c.account.value).toBeUndefined();
    expect(c.positions.value).toEqual([]);
    expect(c.displayOnlySnapshot.value).toBe(data);
    expect(c.cachedFunds.value).toEqual({ pnl: '0', equity: '100', verifiedAt: data.verifiedAt });
    expect(c.accountSnapshotAvailable.value).toBe(false);
    expect(c.accountSyncPending.value).toBe(true);
  });
  it('ignores another lifecycle, newer private event, old backend response, or already known data', async () => {
    for (const reason of ['lifecycle', 'event', 'legacy', 'confirmed']) {
      const { context: c, data, run } = fixture();
      if (reason === 'event') c.getTerminalDisplaySnapshot.mockImplementation(async () => { c.positionRevision++; return { data }; });
      if (reason === 'legacy') c.getTerminalDisplaySnapshot.mockResolvedValue({ data: [] });
      if (reason === 'confirmed') c.accountSnapshotAvailable.value = true;
      await run('1', new AbortController().signal, () => reason !== 'lifecycle');
      expect(c.account.value).toBeUndefined();
      expect(c.cachedFunds.value).toBeUndefined();
      expect(c.displayOnlySnapshot.value).toBeUndefined();
      expect(c.renderOverlays).not.toHaveBeenCalled();
    }
  });
});


it('does not let an older reconnect REST result overwrite a newer periodic snapshot', async () => {
  const old = deferred(), current = deferred(), cash = deferred();
  const newerRow = { symbol: 'ONDOUSDT', quantity: '0.5' };
  const context: Record<string, any> = {
    positionReads: createSnapshotFence(), accountReads: createSnapshotFence(), credentialId: { value: 'test' }, dataGeneration: 3, positionSnapshotRequest: 1,
    positionReconcileRequest: 0, positionReconcileRunning: false, positionRevision: 2, accountRevision: 2,
    dataRequestController: new AbortController(), terminalForeground: true,
    account: { value: 'old' }, positions: { value: [] }, accountSnapshotAvailable: { value: true },
    positionEventChanges: new Map(), mergePositionSnapshots: (rows: any[]) => rows,
    getAccountSnapshot: vi.fn(() => cash.promise), listTerminalPositions: vi.fn().mockReturnValueOnce(old.promise).mockReturnValueOnce(current.promise),
    clearDeferredPositionRetry: vi.fn(), scheduleDeferredPositionRetry: vi.fn(), renderOverlays: vi.fn(), connect: vi.fn(),
    loadProtectionOrders: vi.fn(), lastProtectionReadAt: Date.now(), PROTECTION_RECHECK_MS: 30000
  };
  const reconnect = executeFunction('refreshPositionsAfterAccountReconnect', context)();
  const reconcile = executeFunction('reconcilePositionsFromExchange', context)();
  current.resolve({ data: [newerRow] }); await reconcile;
  old.resolve({ data: [{ symbol: 'ONDOUSDT', quantity: '1' }] }); await reconnect;
  expect(context.positions.value).toEqual([newerRow]);
  cash.resolve({ data: 'cash' }); await Promise.resolve(); await Promise.resolve();
});


it('keeps the refresh guard until both independent facts settle, without delaying positions or protection', async () => {
  const pos = deferred(), cash = deferred();
  const controller = new AbortController();
  const row = { symbol: 'ONDOUSDT', quantity: '0.5' };
  const c: Record<string, any> = {
    positionReads: createSnapshotFence(), accountReads: createSnapshotFence(), readTerminalPages, credentialId: { value: 'test' }, dataGeneration: 3,
    accountDataRequest: 0, accountRevision: 0, positionRevision: 0, dailyBaselineDay: { value: '2026-12-23' },
    dailyAccountBaseline: { value: 'baseline' }, positions: { value: [] }, account: { value: undefined },
    accountSnapshotAvailable: { value: false }, accountSyncPending: { value: true }, positionEventChanges: new Map(),
    instances: { value: [] }, positionHistories: { value: [] }, mergePositionSnapshots: (rows: any[]) => rows,
    mergePositionHistories: (rows: any[]) => rows, loadDisplayOnlySnapshot: vi.fn(), listTerminalPositions: vi.fn(() => pos.promise),
    getAccountSnapshot: vi.fn(() => cash.promise), refreshStrategyInstances: vi.fn(async () => []),
    listStrategyPositionStates: vi.fn(async () => ({data: {rows: []}})), loadProtectionOrders: vi.fn(),
    renderOverlays: vi.fn(), connect: vi.fn(), scheduleDeferredPositionRetry: vi.fn()
  };
  let finished = false;
  const pending = executeFunction('loadAccountData', c)('test', 3, controller.signal, true, false).then((value: boolean) => { finished = true; return value; });
  expect(c.loadProtectionOrders).toHaveBeenCalledWith(true);
  pos.resolve({ data: [row] }); await Promise.resolve(); await Promise.resolve();
  expect(c.positions.value).toEqual([row]);
  expect(c.accountSnapshotAvailable.value).toBe(true);
  expect(finished).toBe(false);
  cash.resolve({ data: 'cash' }); expect(await pending).toBe(true);
  expect(c.account.value).toBe('cash');
});

it('stops old manual-close display polling after an account switch, without changing the new account rows', async () => {
  const old = deferred();
  const row = { symbol: 'ONDOUSDT', quantity: '2' };
  const c: Record<string, any> = {
    credentialId: { value: 'old' }, dataGeneration: 3, terminalForeground: true, positionRevision: 0,
    positionReads: createSnapshotFence(), positions: { value: [row] }, positionEventChanges: new Map(),
    listTerminalPositions: vi.fn(() => old.promise), dataRequestController: new AbortController(),
    setTimeout: (fn: () => void) => fn(), mergePositionSymbolSnapshot: vi.fn(() => []), renderOverlays: vi.fn()
  };
  const pending = executeFunction('waitForPositionClosed', c)('ONDOUSDT', 'old', 3);
  await Promise.resolve(); await Promise.resolve();
  expect(c.listTerminalPositions).toHaveBeenCalledWith('old', 'ONDOUSDT', c.dataRequestController.signal);
  c.credentialId.value = 'new'; c.dataGeneration++;
  old.resolve({ data: [] }); await pending;
  expect(c.positions.value).toEqual([row]);
  expect(c.mergePositionSymbolSnapshot).not.toHaveBeenCalled();
});

it('older strategy status responses cannot overwrite newer confirmed rows', async () => {
  const old = deferred(), fresh = deferred();
  const c: Record<string, any> = {
    credentialId: { value: 'test' }, dataGeneration: 3, instances: { value: [] },
    instanceReads: createSnapshotFence(), readTerminalPages,
    listStrategyInstances: vi.fn().mockReturnValueOnce(old.promise).mockReturnValueOnce(fresh.promise)
  };
  const refresh = executeFunction('refreshStrategyInstances', c);
  const first = refresh();
  const second = refresh();
  fresh.resolve({ data: { rows: [{ id: '42', runtimeActive: false }] } });
  await second;
  old.resolve({ data: { rows: [{ id: '42', runtimeActive: true }] } });
  await first;
  expect(c.instances.value).toEqual([{ id: '42', runtimeActive: false }]);
});

it('strategy verification keeps its original account but never populates a switched account', async () => {
  const old = deferred();
  const c: Record<string, any> = {
    credentialId: { value: 'new' }, dataGeneration: 4, instances: { value: [{ id: 'new' }] },
    instanceReads: createSnapshotFence(), readTerminalPages, listStrategyInstances: vi.fn(() => old.promise)
  };
  const pending = executeFunction('refreshStrategyInstances', c)('old');
  old.resolve({ data: { rows: [{ id: 'old', runtimeActive: true }] } });
  expect(await pending).toEqual([{ id: 'old', runtimeActive: true }]);
  expect(c.instances.value).toEqual([{ id: 'new' }]);
  expect(c.listStrategyInstances).toHaveBeenCalledWith(expect.objectContaining({ credentialId: 'old' }), undefined);
});

it('periodically refreshes local strategy status without fetching trading facts and skips hidden terminal', async () => {
  const c: Record<string, any> = {
    credentialId: { value: 'test' }, terminalForeground: true, instanceStatusRefreshRunning: false,
    dataRequestController: new AbortController(), refreshStrategyInstances: vi.fn(async () => [])
  };
  const tick = executeFunction('reconcileStrategyInstances', c);
  await tick();
  expect(c.refreshStrategyInstances).toHaveBeenCalledWith('test', c.dataRequestController.signal);
  c.terminalForeground = false;
  await tick();
  expect(c.refreshStrategyInstances).toHaveBeenCalledTimes(1);
});


describe('terminal recovery after a failed cold mount or background resume', () => {
  it('retries credential discovery and coalesces concurrent requests without losing the account selection', async () => {
    const context: Record<string, any> = {
      credentialCatalogReady: { value: false }, credentialCatalogRequest: undefined,
      credentials: { value: [] }, credentialId: { value: undefined },
      listCredential: vi.fn().mockRejectedValueOnce(new Error('502')).mockResolvedValueOnce({ data: { rows: [{ id: 'acct' }] } }),
      chart: { value: undefined }, getQuantTimeZone: vi.fn(), scheduleCredentialRetry: vi.fn()
    };
    const ensure = executeFunction('ensureTerminalCredentials', context);
    expect(await ensure()).toBe(false);
    expect(context.credentialCatalogReady.value).toBe(false);
    expect(context.scheduleCredentialRetry).toHaveBeenCalledOnce();
    expect(await Promise.all([ensure(), ensure()])).toEqual([true, true]);
    expect(context.listCredential).toHaveBeenCalledTimes(2);
    expect(context.credentialId.value).toBe('acct');
    expect(context.credentialCatalogReady.value).toBe(true);
  });

  it('does not issue an accountless refresh after failed credential discovery; a later refresh recovers', async () => {
    const context: Record<string, any> = {
      terminalForeground: true, refreshRequest: 0, loading: { value: false },
      credentialId: { value: undefined }, credentials: { value: [] },
      ensureTerminalCredentials: vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true),
      loadTerminalStrategies: vi.fn(), loadData: vi.fn(), accountRefreshPending: false,
      streamStatus: {value: 'CONNECTING'}, ElMessage: {error: vi.fn()}
    };
    const refresh = executeFunction('refresh', context);
    await refresh();
    expect(context.loadData).not.toHaveBeenCalled();
    context.credentialId.value = 'acct';
    await refresh();
    expect(context.loadData).toHaveBeenCalledOnce();
    expect(context.loading.value).toBe(false);
  });

  it('restarts recovery on foreground even when credentials were never loaded', () => {
    const context = {
      terminalActive: true, terminalForeground: false, document: { hidden: false },
      credentials: {value: []}, resumeCachedTerminal: vi.fn(), loadTerminalStrategies: vi.fn(),
      slopePanelVisible: {value: false}
    };
    executeFunction('syncTerminalForeground', context)();
    expect(context.resumeCachedTerminal).toHaveBeenCalledOnce();
  });

  it('preserves same-account same-symbol candles when a full refresh temporarily fails', async () => {
    const { context, load } = setupMarketLoad(Promise.reject(new Error('502')));
    await load('account', 1, new AbortController().signal, true);
    expect(context.klines.value).toEqual([{ openTime: 'old' }]);
    expect(context.chartLoading.value).toBe(false);
    expect(context.renderChart).not.toHaveBeenCalled();
  });

  it('does not show old candles after a symbol switch even when the account stays the same', async () => {
    const { context, load } = setupMarketLoad(Promise.reject(new Error('502')));
    context.symbol.value = 'ETHUSDT';
    await load('account', 1, new AbortController().signal, true);
    expect(context.klines.value).toEqual([]);
    expect(context.renderChart).toHaveBeenCalledOnce();
  });
});
