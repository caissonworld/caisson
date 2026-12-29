/**
 * Website moderation: the launcher's owner (admin wallet) can hide a coin from the CAISSON website, e.g. for an
 * offensive image. It does nothing on chain: the coin keeps trading and stays visible on explorers. The admin
 * signs `hideMessage(...)`; the server checks the signer is the launcher owner on chain.
 */

export const HIDE_MAX_AGE_SECONDS = 600;

export function hideMessage(coin: string, hidden: boolean, reason: string, timestamp: number): string {
  return [
    'CAISSON website moderation',
    `Coin: ${coin.toLowerCase()}`,
    `Action: ${hidden ? 'hide' : 'show'}`,
    `Reason: ${reason}`,
    `Time: ${timestamp}`,
  ].join('\n');
}
