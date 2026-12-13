/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Supplies the legacy decorator helpers Bun's transpiler imports from `bun:wrap`.    │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Applies class, member and parameter decorators through `reflect-metadata`, as          │
 * │   TypeScript's `experimentalDecorators` output does.                                     │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Bun provides `bun:wrap` at run time; a browser bundle has to carry the helpers itself.   │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

type Target = object;

type Key = string | symbol | undefined;

type Decorator = ClassDecorator | PropertyDecorator | MethodDecorator;

/** Called with a descriptor argument, the decorated member is redefined, as `tslib` does. */
export function __legacyDecorateClassTS(
  decorators: Decorator[],
  target: Target,
  ...member: [key?: Key, descriptor?: PropertyDescriptor | null]
): unknown {
  const [key, given] = member;
  const descriptor =
    given === null && key !== undefined
      ? Object.getOwnPropertyDescriptor(target, key)
      : (given ?? undefined);
  const result = Reflect.decorate(decorators as never, target as never, key as never, descriptor);

  if (member.length > 1 && key !== undefined && result)
    Object.defineProperty(target, key, result as PropertyDescriptor);

  return result;
}

export const __legacyDecorateParamTS =
  (index: number, decorator: ParameterDecorator) => (target: Target, key: Key) =>
    decorator(target, key, index);

export const __legacyMetadataTS = (key: string, value: unknown) => Reflect.metadata(key, value);
