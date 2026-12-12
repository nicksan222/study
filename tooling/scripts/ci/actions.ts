/**
 * GitHub Actions command files. Steps hand values to later steps by appending lines to the
 * files named by `GITHUB_OUTPUT`, `GITHUB_ENV` and `GITHUB_STEP_SUMMARY`.
 */
/** Formats single-line `name=value` pairs for `GITHUB_OUTPUT` or `GITHUB_ENV`. */
export function keyValueLines(values: Readonly<Record<string, string>>): string {
  return Object.entries(values)
    .map(([name, value]) => {
      if (/[\r\n]/.test(value)) throw new Error(`${name} must be a single line`);

      return `${name}=${value}\n`;
    })
    .join('');
}

/** Appends to a command file, or prints the text when the script runs outside Actions. */
export async function appendCommandFile(path: string | undefined, text: string): Promise<void> {
  if (!path) {
    console.log(text.trimEnd());

    return;
  }

  const file = Bun.file(path);

  await Bun.write(path, ((await file.exists()) ? await file.text() : '') + text);
}
