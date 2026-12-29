/** Statements that fill a new library in a preview deployment; `undefined` in any other build. */
declare module 'study:sample-library' {
  const sampleLibrary: (() => Promise<readonly string[]>) | undefined;

  export default sampleLibrary;
}
