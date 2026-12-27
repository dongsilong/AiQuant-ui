import { compileTemplate, parse } from '@vue/compiler-sfc';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const page = readFileSync(new URL('../index.vue', import.meta.url), 'utf8');
const api = readFileSync(new URL('../../../../api/quant/index.ts', import.meta.url), 'utf8');

describe('strategy binding conflict preview', () => {
  it('warns on overlapping selected accounts and symbols while still permitting a stopped draft save', () => {
    const { descriptor } = parse(page);
    expect(compileTemplate({ source: descriptor.template!.content, filename: 'index.vue', id: 'binding-conflict' }).errors).toEqual([]);
    expect(page).toContain('watch([dialogVisible, () => form.id, credentialIds, selectedSymbolIds]');
    expect(page).toContain('version === bindingConflictVersion && dialogVisible.value');
    expect(page).toContain('可保存为停用的备用策略，但不可同时启用');
    expect(page).toContain('await replaceStrategySymbols(form.id, bindings)');
    expect(page).toContain('await preflightStrategy(row.id)');
    expect(api).toContain("/quant/strategy/binding-conflicts");
  });
});
