type StrategyListRow = { id: string | number; strategyName: string };
type StrategyListResponse = { data?: { rows?: StrategyListRow[]; total?: number } };
type StrategyListLoader = (query: { pageNum: number; pageSize: number }) => Promise<StrategyListResponse>;
type OpeningStrategyOption = { value: string; label: string };

export const openingStrategyOptions = (): OpeningStrategyOption[] => [
  { value: 'MANUAL', label: '人工操作' },
  { value: 'UNKNOWN', label: '待核实' }
];

const exactStrategyId = (value: string | number): string => {
  if (typeof value === 'number' && (!Number.isSafeInteger(value) || value <= 0)) throw new Error('Imprecise strategy ID');
  const id = String(value);
  if (!/^[1-9][0-9]{0,18}$/.test(id) || BigInt(id) > 9223372036854775807n) throw new Error('Invalid strategy ID');
  return id;
};

// Load the same authorized strategy catalog used by other strategy selectors, never filter by mutable labels.
export const buildOpeningStrategyOptions = async (load: StrategyListLoader): Promise<OpeningStrategyOption[]> => {
  const byId = new Map<string, string>();
  const pageSize = 100;
  let loaded = 0;
  for (let pageNum = 1; ; pageNum++) {
    const { data } = await load({ pageNum, pageSize });
    if (!Array.isArray(data?.rows)) throw new Error('Invalid strategy list');
    const before = byId.size;
    for (const row of data.rows) {
      if (typeof row.strategyName !== 'string' || !row.strategyName.trim()) continue;
      byId.set(exactStrategyId(row.id), row.strategyName);
    }
    loaded += data.rows.length;
    const total = Number(data.total ?? loaded);
    if (!Number.isSafeInteger(total) || total < 0) throw new Error('Invalid strategy total');
    if (!data.rows.length || loaded >= total) break;
    if (byId.size === before) throw new Error('No progress loading strategy list');
  }
  const fixed = openingStrategyOptions();
  const labelCounts = new Map<string, number>();
  for (const label of [...fixed.map(option => option.label), ...byId.values()]) {
    labelCounts.set(label, (labelCounts.get(label) ?? 0) + 1);
  }
  return [...Array.from(byId, ([value, name]) => ({
    value, label: (labelCounts.get(name) ?? 0) > 1 ? `${name} (${value})` : name
  })), ...fixed];
};
