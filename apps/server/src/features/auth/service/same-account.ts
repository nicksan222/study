/** @file Compares the persisted identity and credentials of two accounts. */

import type { Account } from '@study/server';

export const sameAccount = (a: Account, b: Account) =>
  a.subject === b.subject &&
  a.clientId === b.clientId &&
  a.refreshToken === b.refreshToken &&
  a.sharing === b.sharing &&
  a.email === b.email;
