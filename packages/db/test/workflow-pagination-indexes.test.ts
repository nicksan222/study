import { test } from '@study/testing';
import { sql } from 'drizzle-orm';

test.server.stable(
  'workflow pagination queries can use the matching SQLite indexes',
  async ({ databases, expect }) => {
    const location = await databases();
    const db = await location.open();
    const plans = [
      db.orm.all<{ detail: string }>(
        sql`EXPLAIN QUERY PLAN SELECT id FROM workflow_instances ORDER BY created_at DESC, rowid DESC LIMIT 10`
      ),
      db.orm.all<{ detail: string }>(
        sql`EXPLAIN QUERY PLAN SELECT id FROM workflow_instances WHERE json_extract(input, '$.event.correlationId') = 'correlation' ORDER BY created_at DESC, rowid DESC LIMIT 10`
      )
    ];

    expect(plans[0]![0]!.detail).toMatch(/workflow_instances_admission_idx/);
    expect(plans[1]![0]!.detail).toMatch(/workflow_instances_correlation_idx/);
  }
);
