import { Injectable } from '@nestjs/common';
import type { Type } from '@nestjs/common';
import { DiscoveryModule } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { expect, it } from 'vite-plus/test';

import { BunSnapshotStrategy } from './bun/snapshots/bun-snapshot.strategy.ts';
import { SnapshotService } from './snapshot.service.ts';
import { SnapshotHost } from './strategies/snapshot.strategy.ts';

@Injectable()
@SnapshotHost({ atomicReplace: true })
class SecondHost extends BunSnapshotStrategy {}

@Injectable()
@SnapshotHost({ atomicReplace: true })
class NotAStrategy {}

it.each<[string, Type[], string]>([
  ['no host', [], 'No snapshot host is registered'],
  ['two hosts', [BunSnapshotStrategy, SecondHost], 'More than one snapshot host is registered'],
  ['a host of another type', [NotAStrategy], 'NotAStrategy is not a snapshot host']
])('refuses %s', async (_, hosts, message) => {
  const module = await Test.createTestingModule({
    imports: [DiscoveryModule],
    providers: [SnapshotService, ...hosts]
  }).compile();

  expect(() => module.get(SnapshotService).host).toThrow(message);
});
