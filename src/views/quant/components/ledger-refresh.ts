/** Coalesce bursts and serialize automatic reloads. Stop also drops any queued reload. */
export function createLedgerRefresh(reload: () => Promise<void>, delay = 600) {
  let running = false;
  let pending = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const request = () => {
    pending = true;
    if (running || timer !== undefined) return;
    timer = setTimeout(async () => {
      timer = undefined;
      pending = false;
      running = true;
      try {
        await reload();
      } catch {
        // The page keeps its last good rows and can retry on the next event or manual refresh.
      } finally {
        running = false;
        if (pending) request();
      }
    }, delay);
  };
  return { request, stop: () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    pending = false;
  } };
}

/** Accept only complete events from the dedicated ledger stream, never heartbeats. */
export function ledgerEventParser(onEvent: () => void) {
  let buffer = '';
  let event = '';
  let data = '';
  return (chunk: string) => {
    buffer += chunk;
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() || '';
    for (const line of lines) {
      if (!line) {
        if (event === 'quant.ledger' && (data === 'ready' || data === 'changed')) onEvent();
        event = '';
        data = '';
      } else if (line.startsWith('event:')) {
        event = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        data = line.slice(5).trim();
      }
    }
  };
}
