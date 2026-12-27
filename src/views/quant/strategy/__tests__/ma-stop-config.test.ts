import { compileTemplate, parse } from '@vue/compiler-sfc';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const panel = readFileSync(new URL('../../../../components/quant/StrategyRuntimeConfigPanel.vue', import.meta.url), 'utf8');
const page = readFileSync(new URL('../index.vue', import.meta.url), 'utf8');

describe('MA Cross stop loss configuration', () => {
  it('allows editing default and symbol rates and strategy JSON', () => {
    const { descriptor } = parse(panel);
    expect(compileTemplate({ source: descriptor.template!.content, filename: 'StrategyRuntimeConfigPanel.vue', id: 'ma-stop' }).errors).toEqual([]);
    expect(panel).not.toMatch(/v-model="(?:form.defaultStopLossRatio|scope.row.stopLossRatio)"[^>]*readonly/);
    expect(panel).toContain('留空使用默认止损');
    expect(page).not.toContain(':readonly="form.pluginCode === \'ma_cross_step\'"');
    expect(page).toContain('v-model="maParameterJson"');
    expect(page).toContain('validMaJson(maParameterJson.value)');
    expect(page).toContain("form.pluginCode === 'ma_cross_step' ? '{}'");
  });
  it('keeps an explicit symbol rate and resolves blank rates from the default before validation and submit', () => {
    expect(page).toContain("row.stopLossRatio == null || row.stopLossRatio === '' ? form.defaultStopLossRatio : row.stopLossRatio");
    expect(page).toContain('bindings.some(');
    expect(page).toContain('replaceStrategySymbols(form.id, bindings)');
    expect(page).not.toContain("row.stopLossRatio = '0.05'");
  });
});
