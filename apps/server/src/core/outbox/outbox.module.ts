import { Module } from '@nestjs/common';
import { DiscoveryModule } from '@nestjs/core';

import { SchedulingModule } from '../scheduling/scheduling.module.ts';
import { OutboxDispatcher } from './outbox-dispatcher.service.ts';
import { ConfigurableOutboxModule } from './outbox.module-definition.ts';
import { OutboxRepository } from './outbox.repository.ts';
import { OutboxService } from './outbox.service.ts';

/**
 * Transactional workflow events, delivered after commit to `@StartsOn` workflows and
 * `@OnOutboxEvent` handlers. Import it once with `OutboxModule.forRoot()`.
 */
@Module({
  imports: [DiscoveryModule, SchedulingModule],
  providers: [OutboxRepository, OutboxService, OutboxDispatcher],
  exports: [OutboxService, OutboxDispatcher]
})
export class OutboxModule extends ConfigurableOutboxModule {}
