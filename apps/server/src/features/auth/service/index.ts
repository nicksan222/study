/** @file Composes auth application operations behind the feature boundary. */

import { defineService } from '@study/server';

import { makeAuth } from './session.ts';

export const Auth = defineService('study/Auth', makeAuth);
