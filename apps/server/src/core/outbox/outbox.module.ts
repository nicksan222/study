import { Module } from '@nestjs/common';
import { DiscoveryModule } from '@nestjs/core';

import { OutboxDispatcher } from './outbox-dispatcher.service.ts';
import { OutboxService } from './outbox.service.ts';

/** Transactional workflow events and their delivery to `@StartsOn` workflows. */
@Module({
  imports: [DiscoveryModule],
  providers: [OutboxService, OutboxDispatcher],
  exports: [OutboxService, OutboxDispatcher]
})
export class OutboxModule {}
