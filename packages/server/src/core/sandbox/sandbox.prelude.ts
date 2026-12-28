/**
 * Runs inside the interpreter before the submitted code. It builds the callable `study` tree and
 * `console` from two host functions and returns the encoder used for the final result.
 */
export const prelude = `((callHost, writeLog, functionNames) => {
  const encode = (value) =>
    JSON.stringify(value, (_key, item) => (typeof item === 'bigint' ? item.toString() : item)) ?? 'null';

  const describe = (value) => {
    if (typeof value === 'string') return value;
    if (value instanceof Error) return String(value);
    try { return encode(value); } catch { return String(value); }
  };

  const defineFunction = (name) => {
    const path = name.split('.');
    const last = path.pop();
    let parent = globalThis;
    for (const part of path) parent = parent[part] ??= Object.create(null);
    parent[last] = async (input) =>
      JSON.parse(await callHost(name, input === undefined ? '' : encode(input)));
  };

  const write = (...values) => writeLog(values.map(describe).join(' '));

  functionNames.forEach(defineFunction);
  globalThis.console = { log: write, info: write, warn: write, error: write, debug: write };

  return encode;
})`;
