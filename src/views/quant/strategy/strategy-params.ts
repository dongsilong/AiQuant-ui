/**
 * 解析策略参数 JSON，并将 JSON 数字字面量保留为十进制字符串。
 * 插件参数的 number 类型由后端 BigDecimal 校验，前端不应先转成 IEEE-754 number。
 */
export const parseStrategyParams = (json: string): Record<string, unknown> => {
  const normalized = json.replace(
    /("(?:\\.|[^"\\])*")|(-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)/g,
    (token, quoted: string | undefined, numeric: string | undefined) => quoted ?? JSON.stringify(numeric ?? token)
  );
  const value: unknown = JSON.parse(normalized);
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('策略参数 JSON 必须为对象');
  }
  return value as Record<string, unknown>;
};
