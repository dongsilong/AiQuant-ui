import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const source = readFileSync(new URL('../../trade-decision-log/index.vue', import.meta.url), 'utf8');

describe('trade decision strategy filter', () => {
  it('uses a searchable, clearable select and retains the existing name query', () => {
    expect(source).toMatch(/<el-select\s+v-model="query.strategyName"[\s\S]*?clearable[\s\S]*?filterable[\s\S]*?@visible-change="loadStrategyOptions"/);
    expect(source).toContain('v-for="name in strategyNames" :key="name" :label="name" :value="name"');
    expect(source).not.toContain('<el-input v-model="query.strategyName"');
    expect(source).toContain('applied = { ...query');
    expect(source).toContain('Object.keys(query).forEach(key => delete query[key as keyof TradeDecisionQuery])');
  });

  it('reads the accessible catalog on demand, paginates and preserves prior options on failure', () => {
    expect(source).toContain('if (!visible || strategyOptionsLoading.value) return');
    expect(source).toContain('await listStrategies({ pageNum, pageSize })');
    expect(source).toContain('names.add(strategy.strategyName)');
    expect(source).toContain("names.add('手动操作')");
    expect(source).toContain("names.add('外部交易／策略未确认')");
    expect(source).toContain('loaded += data.rows.length');
    expect(source).toContain('pageNum++');
    expect(source).toContain('strategyNames.value = [...names]');
    expect(source).not.toContain('strategyNames.value = []');
  });
});
