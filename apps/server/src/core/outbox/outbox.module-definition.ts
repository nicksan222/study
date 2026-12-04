import { ConfigurableModuleBuilder } from '@nestjs/common';

export interface OutboxModuleOptions {
  /** Events read per subscription and transaction. Default 100. */
  readonly batchSize?: number;
}

export const {
  ConfigurableModuleClass: ConfigurableOutboxModule,
  MODULE_OPTIONS_TOKEN: OUTBOX_OPTIONS
} = new ConfigurableModuleBuilder<OutboxModuleOptions>()
  .setClassMethodName('forRoot')
  .setFactoryMethodName('createOutboxOptions')
  .build();
