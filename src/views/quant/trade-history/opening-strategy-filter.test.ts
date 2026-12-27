import { describe, expect, it, vi } from 'vitest';
import { buildOpeningStrategyOptions, openingStrategyOptions } from './opening-strategy-filter';
import historySource from './index.vue?raw';
import ledgerSource from '../components/AdminLedgerTable.vue?raw';

describe('trade history opening ownership filter', () => {
  it('pages the existing authorized strategy list, preserves exact IDs, and distinguishes equal labels', async () => {
    const load = vi.fn()
      .mockResolvedValueOnce({ data: { total: 4, rows: [{ id: '9007199254740993', strategyName: 'MA' }, { id: '9007199254740994', strategyName: 'MA' }] } })
      .mockResolvedValueOnce({ data: { total: 4, rows: [{ id: '9007199254740993', strategyName: 'MA' }, { id: 3, strategyName: '人工操作' }] } });
    expect(await buildOpeningStrategyOptions(load)).toEqual([
      { value: '9007199254740993', label: 'MA (9007199254740993)' },
      { value: '9007199254740994', label: 'MA (9007199254740994)' },
      { value: '3', label: '人工操作 (3)' }, ...openingStrategyOptions()
    ]);
    expect(load.mock.calls).toEqual([[{ pageNum: 1, pageSize: 100 }], [{ pageNum: 2, pageSize: 100 }]]);
  });

  it('keeps fixed manual and unknown selections without a strategy catalog', async () => {
    expect(await buildOpeningStrategyOptions(async () => ({ data: { rows: [], total: 0 } }))).toEqual(openingStrategyOptions());
  });

  it('rejects unsafe or out-of-range ID values rather than filtering the wrong strategy', async () => {
    for (const id of [9007199254740992, '9223372036854775808', '01', '-1', 'MANUAL']) {
      await expect(buildOpeningStrategyOptions(async () => ({ data: { rows: [{ id, strategyName: 'MA' }], total: 1 } }))).rejects.toThrow();
    }
  });

  it('wires a lazy searchable clearable select to the original server query, not current-page filtering', () => {
    expect(historySource).toContain("key: 'openingStrategy'");
    expect(historySource).toContain('filterable: true');
    expect(historySource).toContain('onVisibleChange: loadStrategyOptions');
    expect(historySource).toContain('listTradeHistory({ ...query })');
    expect(ledgerSource).toContain(':filterable="filter.filterable"');
    expect(ledgerSource).toContain('@visible-change="filter.onVisibleChange?.($event)"');
    expect(ledgerSource).toContain('clearable');
  });
});
