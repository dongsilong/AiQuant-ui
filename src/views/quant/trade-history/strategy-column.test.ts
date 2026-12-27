import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
const source = readFileSync(new URL('./index.vue', import.meta.url), 'utf8');
describe('trade history opening strategy column', () => {
  it('adds the historical strategy display after the symbol and does not fetch per row', () => {
    expect(source).toMatch(/prop: 'symbol'[^\n]+\n\s*\{ prop: 'strategyName', label: '运行策略'/);
    expect(source).toContain("row.strategyName.trim() ? row.strategyName : '待核实'");
    expect((source.match(/await listTradeHistory\(/g) ?? []).length).toBe(1);
    expect(source).not.toContain('listStrategies(');
  });
});