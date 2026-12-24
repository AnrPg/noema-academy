/**
 * DeviceSecrets (docs/adr/057 "The token rule", docs/TOOL_TASKS.md §16): secrets that stay on THIS device, encrypted — the
 * learner's keys and tokens for their own tool accounts (AWS, Databricks, Fabric, Foundry). Never part of the account's store
 * (so never synced, backed up or exported), never logged. A value is opaque text to the port (the composition keeps JSON in it);
 * a name is the caller's ("<account>|tool:aws@1"). The browser keeps them in IndexedDB, encrypted with AES-GCM under a key that
 * cannot leave the browser (src/adapters/browser/device-secrets.ts); the memory adapter is the reference and the tests' stand-in.
 *
 * The contract suite every adapter passes: src/ports/contract/device-secrets.contract.ts.
 */
export interface DeviceSecrets {
  /** keeps a value under a name (replacing what the name held) */
  put(name: string, value: string): Promise<void>;
  /** the value of a name, or null */
  get(name: string): Promise<string | null>;
  /** forgets a name and its value (nothing when it is not there) */
  remove(name: string): Promise<void>;
  /** the names that start with a prefix, sorted */
  names(prefix: string): Promise<readonly string[]>;
  /** forgets every name that starts with a prefix, without reading a value (so without the device's key: an account's records
      when it logs out of a shared device) → how many went; an empty prefix forgets nothing, never everything */
  removeAll(prefix: string): Promise<number>;
}
