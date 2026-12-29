import { fallback, http, type Transport } from 'viem';

/** One transport over several RPCs: when one refuses (429, timeout), the same request goes to the next. */
export function transportOver(urls: string[], batch = false): Transport {
  const one = (url: string) => http(url, { timeout: 12_000, retryCount: urls.length > 1 ? 0 : 2, ...(batch ? { batch: { batchSize: /drpc\.org/.test(url) ? 3 : 10 } } : {}) });
  return urls.length === 1 ? one(urls[0]!) : fallback(urls.map(one), { retryCount: 2, retryDelay: 400 });
}
