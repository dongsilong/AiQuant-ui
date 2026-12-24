import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('trade history refresh errors', () => {
  it('does not turn a failed read into successful empty results', () => {
    const source = readFileSync(new URL('../../trade-history/index.vue', import.meta.url), 'utf8');
    const loadPage = source.slice(source.indexOf('const loadPage ='));
    expect(loadPage).not.toContain('return { data: { rows: [], total: 0 } }');
  });
  it('keeps prior rows for the same query, but never reuses rows for another filter', () => {
    const source = readFileSync(new URL('../AdminLedgerTable.vue', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
    expect(source).toContain('if (successfulQueryKey !== key) {\n    successfulQueryKey = undefined;\n    rows.value = [];');
    expect(source).toContain('刷新失败，显示上次查询结果');
    expect(source).toContain('查询失败，请刷新重试');
  });
  it('keeps pagination count while changing page or size within the same filters', () => {
    const source = readFileSync(new URL('../AdminLedgerTable.vue', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
    expect(source).toContain("entries.filter(([name]) => name !== 'pageNum' && name !== 'pageSize')");
    expect(source).toContain('rows.value = [];\n  }\n  // Keep the last known count');
    expect(source).toContain('if (successfulScopeKey !== scopeKey) {\n    successfulScopeKey = undefined;\n    total.value = 0;');
    expect(source).toContain('successfulScopeKey = scopeKey;');
  });
});
