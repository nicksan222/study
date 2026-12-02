/** @file Composes system persistence with canonical typed store declarations. */

import * as schema from '@study/db';
import { defineStore, storeQuery } from '@study/server';
import { Schema } from 'effect';

import { makeSystemStore } from './search.ts';

export const HealthStore = defineStore({
  name: 'study/SystemHealthStore',
  entity: { singular: 'health', plural: 'healths' },
  make: ({ db }) => ({
    queries: {
      health: storeQuery({
        role: 'required',
        input: Schema.Void,
        output: Schema.Boolean,
        run: () => {
          db.orm.select().from(schema.projects).limit(1).all();

          return true;
        }
      })
    },
    mutations: {}
  })
});

export const SystemStore = defineStore({
  name: 'study/SystemStore',
  entity: { singular: 'search', plural: 'searches' },
  make: (resources) => makeSystemStore(resources)
});
