/**
 * Job-store port: long jobs of this device kept between page loads (the pack builder's jobs, src/features/pack-builder),
 * one record per job keyed by its `id`. A record may hold binary data (Blobs), so the store keeps it as a structured
 * clone, never as JSON text.
 */
import type { AsyncResult } from '../kernel/result.ts';

export interface JobStore<T extends { readonly id: string }> {
  put(job: T): AsyncResult<void>;
  get(id: string): AsyncResult<T | undefined>;
  delete(id: string): AsyncResult<void>;
  all(): AsyncResult<T[]>;
}
