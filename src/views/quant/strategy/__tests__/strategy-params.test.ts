import { describe, expect, it } from 'vitest';
import { parseStrategyParams } from '../strategy-params';

describe('parseStrategyParams', () => {
  it('preserves JSON number tokens as exact decimal strings', () => {
    expect(
      parseStrategyParams(
        '{"ratio":0.123456789012345678901234567890,"large":900719925474099312345,"tiny":1.2345e-25,"enabled":true,"label":"price 123.45"}'
      )
    ).toEqual({
      ratio: '0.123456789012345678901234567890',
      large: '900719925474099312345',
      tiny: '1.2345e-25',
      enabled: true,
      label: 'price 123.45'
    });
  });

  it('rejects non-object parameter JSON', () => {
    expect(() => parseStrategyParams('[]')).toThrow('策略参数 JSON 必须为对象');
    expect(() => parseStrategyParams('null')).toThrow('策略参数 JSON 必须为对象');
  });

  it('rejects malformed JSON', () => {
    expect(() => parseStrategyParams('{"ratio":01}')).toThrow();
  });
});
