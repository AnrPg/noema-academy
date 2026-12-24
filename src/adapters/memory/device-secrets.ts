/** DeviceSecrets in memory (src/ports/device-secrets.ts): the reference adapter, and the stand-in of the tests and of a page
    without IndexedDB or WebCrypto (the secrets then last as long as the page). */
import type { DeviceSecrets } from '../../ports/device-secrets.ts';

export function memoryDeviceSecrets(): DeviceSecrets {
  const m = new Map<string, string>();
  return {
    put(name, value) {
      m.set(name, value);
      return Promise.resolve();
    },
    get: name => Promise.resolve(m.get(name) ?? null),
    remove(name) {
      m.delete(name);
      return Promise.resolve();
    },
    names: prefix => Promise.resolve([...m.keys()].filter(k => k.startsWith(prefix)).sort()),
  };
}
