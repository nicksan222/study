import type { Type } from '@nestjs/common';
import type { ModuleRef } from '@nestjs/core';
import { UnknownElementException } from '@nestjs/core/errors/exceptions/unknown-element.exception.js';

/** Resolve a late-bound participant, which may be absent from an isolated feature module. */
export function optionalProvider<T>(modules: ModuleRef, token: Type<T> | symbol): T | undefined {
  try {
    return modules.get<T>(token, { strict: false });
  } catch (error) {
    if (error instanceof UnknownElementException) return undefined;

    throw error;
  }
}
