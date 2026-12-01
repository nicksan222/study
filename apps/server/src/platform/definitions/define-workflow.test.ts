/** @file Checks that defineWorkflow preserves the versioned native workflow identity and its idempotency-key function. */

import { test } from '@study/testing';
import { Schema } from 'effect';

import { defineWorkflow } from '#server/platform/definitions/define-workflow';

test.unit.stable(
  'workflow retains versioned identity and native schemas',
  ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    const workflow = defineWorkflow({
      name: 'study/test',
      version: 2,
      payload: Schema.Struct({ id: Schema.String }),
      success: Schema.String,
      error: Schema.String,
      idempotencyKey: (p) => p.id
    });

    assert.ok(workflow._tag === 'study/test/v2');
    assert.strictEqual(workflow.version, 2);
    assert.ok(workflow.idempotencyKey({ id: 'abc' }) === 'abc');
  }
);
