import { onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, watch, type Ref } from 'vue';
import { getToken } from '@/utils/auth';
import { createLedgerRefresh, ledgerEventParser } from './ledger-refresh';

export function useLedgerLiveRefresh(kind: 'order' | 'trade' | 'trade-history' | 'trade-decision-log' | undefined, account: Ref<number | string | undefined>,
  reload: () => Promise<void>) {
  const status = ref('正在连接实时刷新');
  const refresh = createLedgerRefresh(reload);
  let connection: AbortController | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let active = false;
  let failures = 0;

  const stop = () => {
    connection?.abort();
    connection = undefined;
    if (retry !== undefined) clearTimeout(retry);
    retry = undefined;
    refresh.stop();
  };
  const connect = () => {
    if (!kind || !active || document.hidden || connection) return;
    const controller = new AbortController();
    connection = controller;
    const target = account.value;
    const query = new URLSearchParams();
    if (target != null && target !== '' && target !== 'ALL') query.set('credentialId', String(target));
    const url = `${import.meta.env.VITE_APP_BASE_API}/quant/${kind}/ledger/changes?${query}`;
    let reconnect = true;
    void (async () => {
      try {
        const response = await fetch(url, {
          headers: { Accept: 'text/event-stream', Authorization: `Bearer ${getToken() || ''}`,
            clientid: import.meta.env.VITE_APP_CLIENT_ID },
          signal: controller.signal
        });
        if (controller.signal.aborted) return;
        if ([401, 403, 404].includes(response.status)
          || response.ok && !response.headers.get('Content-Type')?.includes('text/event-stream')) {
          reconnect = false;
          status.value = '实时刷新不可用，可手动刷新';
          return;
        }
        if (!response.ok || !response.body) throw new Error('ledger stream unavailable');
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        const parse = ledgerEventParser(() => {
          if (controller.signal.aborted || document.hidden) return;
          failures = 0;
          status.value = '实时刷新已连接';
          refresh.request();
        });
        try {
          while (!controller.signal.aborted) {
            const { value, done } = await reader.read();
            if (done) break;
            parse(decoder.decode(value, { stream: true }));
          }
        } finally {
          reader.releaseLock();
        }
      } catch {
        // Retry only the local notification connection, never the exchange.
      } finally {
        if (connection === controller) {
          connection = undefined;
          if (reconnect && active && !document.hidden) {
            status.value = '实时刷新重连中，可手动刷新';
            retry = setTimeout(connect, Math.min(30_000, 1000 * 2 ** Math.min(failures++, 5)));
          }
        }
      }
    })();
  };

  const visibilityChanged = () => {
    if (document.hidden) stop();
    else connect();
  };
  const start = () => {
    if (!kind || active) return;
    active = true;
    document.addEventListener('visibilitychange', visibilityChanged);
    connect();
  };
  const deactivate = () => {
    active = false;
    document.removeEventListener('visibilitychange', visibilityChanged);
    stop();
  };
  watch(account, () => { stop(); failures = 0; connect(); });
  onMounted(start);
  onActivated(start);
  onDeactivated(deactivate);
  onBeforeUnmount(deactivate);
  return status;
}
