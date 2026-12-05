/** Package families excluded from application workspaces. */
export const runtimeFamily = 'effect';

export function excludesRuntimePackage(specifier: string): boolean {
  const name = specifier.split('/');

  return name[0] === runtimeFamily || (name[0] === `@${runtimeFamily}` && Boolean(name[1]));
}

export function excludesDecoratorValidation(specifier: string): boolean {
  return /^class-(?:validator|transformer)(?:\/|$)/.test(specifier);
}
