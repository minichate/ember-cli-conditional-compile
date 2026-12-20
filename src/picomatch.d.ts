declare module 'picomatch' {
  interface PicomatchOptions {
    dot?: boolean;
  }
  type Matcher = (input: string) => boolean;
  function picomatch(
    glob: string | string[],
    options?: PicomatchOptions,
  ): Matcher;
  export default picomatch;
}
