// LAN addresses printed at start-up, so friends know what to type in their browser.
import type { NetworkInterfaceInfo } from 'node:os';

/** True for the private IPv4 ranges of a home or school network (RFC 1918). */
export function isPrivateIPv4(address: string): boolean {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(address);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

export interface LanAddress {
  name: string;
  address: string;
}

/** Every private IPv4 address of the machine (Wi-Fi, Ethernet, virtual adapters…). */
export function lanAddresses(interfaces: NodeJS.Dict<NetworkInterfaceInfo[]>): LanAddress[] {
  const out: LanAddress[] = [];
  for (const [name, infos] of Object.entries(interfaces)) {
    for (const info of infos ?? []) {
      if (info.family === 'IPv4' && !info.internal && isPrivateIPv4(info.address)) out.push({ name, address: info.address });
    }
  }
  return out;
}
