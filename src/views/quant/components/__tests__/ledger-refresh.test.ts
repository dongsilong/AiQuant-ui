import { describe, it, vi, expect } from 'vitest';
import { createLedgerRefresh, ledgerEventParser } from '../ledger-refresh';

describe('ledger live refresh', () => {
  it('only triggers for complete ledger signals, not account events or heartbeat', () => {
    const notify = vi.fn();
    const parse = ledgerEventParser(notify);
    parse(': heartbeat\r\n\r\nevent: quant.account\ndata: ready\n\nevent: quant.ledger\nda');
    expect(notify).not.toHaveBeenCalled();
    parse('ta: ready\r\n\r\nevent: quant.ledger\ndata: changed\n\n');
    expect(notify).toHaveBeenCalledTimes(2);
  });

  it('coalesces a burst, serializes refreshes, and drops queued work on stop', async () => {
    vi.useFakeTimers();
    try {
      let finish!: () => void;
      const reload = vi.fn(() => new Promise<void>(resolve => { finish = resolve; }));
      const refresh = createLedgerRefresh(reload, 10);
      refresh.request();
      refresh.request();
      await vi.advanceTimersByTimeAsync(10);
      expect(reload).toHaveBeenCalledTimes(1);
      refresh.request();
      refresh.request();
      await vi.advanceTimersByTimeAsync(20);
      expect(reload).toHaveBeenCalledTimes(1);
      finish();
      await vi.advanceTimersByTimeAsync(10);
      expect(reload).toHaveBeenCalledTimes(2);
      refresh.request();
      refresh.stop();
      finish();
      await vi.advanceTimersByTimeAsync(20);
      expect(reload).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});
