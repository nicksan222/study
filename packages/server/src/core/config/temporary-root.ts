/** The OS directory for transient server files. */
export function temporaryRoot(): string {
  return Bun.env.TMPDIR ?? Bun.env.TEMP ?? Bun.env.TMP ?? '/tmp';
}
