/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Leases the database in a Web Worker, where storage itself is exclusive.            │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Stands in for `ownership.service.ts`, which binds a socket a worker cannot open.       │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ The origin private file system's pool holds a sync access handle per file, which no      │
 * │ other worker can take while this one lives, so opening the database fails closed there.  │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { Injectable } from '@nestjs/common';

import type { DatabaseLease } from './ownership.types.ts';

@Injectable()
export class WebOwnershipService {
  acquire(path: string): Promise<DatabaseLease> {
    return Promise.resolve({ path, release: () => Promise.resolve() });
  }
}
