import { Scope } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InvalidClassScopeException } from '@nestjs/core/errors/exceptions/invalid-class-scope.exception.js';
import { Test } from '@nestjs/testing';
import { expect, test } from 'vite-plus/test';

import { optionalProvider } from './optional-provider.ts';

test('only missing providers are optional', async ({ onTestFinished }) => {
  const scoped = Symbol('scoped');
  const singleton = Symbol('singleton');
  const value = { ready: true };
  const context = await Test.createTestingModule({
    providers: [
      { provide: scoped, scope: Scope.REQUEST, useFactory: () => ({}) },
      { provide: singleton, useValue: value }
    ]
  }).compile();

  onTestFinished(() => context.close());
  const modules = context.get(ModuleRef);

  expect(optionalProvider(modules, Symbol('missing'))).toBeUndefined();
  expect(optionalProvider(modules, singleton)).toBe(value);
  expect(() => optionalProvider(modules, scoped)).toThrow(InvalidClassScopeException);
});
