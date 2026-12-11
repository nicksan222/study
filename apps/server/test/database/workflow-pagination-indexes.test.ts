import { sql } from 'drizzle-orm';

import { executionEventCorrelationId } from '#core/database/execution-event-sql';
import { workflow_instances } from '#core/database/index';

import { test } from './database.fixture.ts';

test('workflow pagination queries can use the matching SQLite indexes', async ({
  databases,
  expect
}) => {
  const location = await databases();
  const db = await location.open();
  const plans = [
    db.orm.all<{ detail: string }>(
      sql`EXPLAIN QUERY PLAN SELECT id FROM workflow_instances ORDER BY created_at DESC, rowid DESC LIMIT 10`
    ),
    db.orm.all<{ detail: string }>(
      sql`EXPLAIN QUERY PLAN SELECT id FROM workflow_instances WHERE ${executionEventCorrelationId(workflow_instances.input)} = 'correlation' ORDER BY created_at DESC, rowid DESC LIMIT 10`
    )
  ];

  expect(plans[0]![0]!.detail).toMatch(/workflow_instances_admission_idx/);
  expect(plans[1]![0]!.detail).toMatch(/workflow_instances_correlation_idx/);
});
