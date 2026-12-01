/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Director D321 (2026-12-01), S3 FINISH: read the owner's REAL Charter and its REAL integrity result for the shadow collector.
 * It replaces D57's stand-in (default Charter, integrity marked true). Read-only: it never writes, repairs or widens the Charter.
 * Four honest outcomes:
 *   signed      a stored Charter whose signature checks out        -> that Charter, integrityOk true
 *   built-in    nothing stored (the owner has signed none yet)    -> the default Charter, integrityOk true (the default is the app's own)
 *   untrusted   stored but unreadable, unsigned or tampered       -> the default Charter, integrityOk FALSE (the view then says NEVER)
 *   no-storage  no browser storage here (tests, workers)          -> the default Charter, integrityOk true (stand-in, said so in `status`)
 * Metadata is not security: the real permission check still happens when a tool runs.
 */
import { browserCharterStorage, readCharter, type CharterStorage } from '../mind/charter/charterStore';
import { defaultCharter, type Charter, type Sha256 } from '../mind/charter/charter';
import { sha256Sync } from './syncSha256';

export type ShadowCharterStatus = 'signed' | 'built-in' | 'untrusted' | 'no-storage';
export interface ShadowCharter {
  readonly charter: Charter;
  readonly integrityOk: boolean;
  readonly status: ShadowCharterStatus;
}

export function readShadowCharter(storage: CharterStorage | null = browserCharterStorage(), sha256: Sha256 = sha256Sync): ShadowCharter {
  try {
    if (storage === null) return { charter: defaultCharter(), integrityOk: true, status: 'no-storage' };
    const load = readCharter(storage, sha256);
    if (load.status === 'signed') return { charter: load.charter, integrityOk: true, status: 'signed' };
    if (load.status === 'built-in') return { charter: load.charter, integrityOk: true, status: 'built-in' };
    return { charter: defaultCharter(), integrityOk: false, status: 'untrusted' };
  } catch {
    return { charter: defaultCharter(), integrityOk: false, status: 'untrusted' };
  }
}
