export type FeatureFlags = Record<string, boolean>;

export type FlagPattern = string | RegExp;

export type IncludeDirByFlag = Record<string, FlagPattern[]>;

export interface FeatureFlagsConfig {
  featureFlags: FeatureFlags;
  includeDirByFlag?: IncludeDirByFlag;
}

export type FeatureFlagsConfigFactory = (
  environment: string,
) => FeatureFlagsConfig;

export type ExcludedFileBehavior = 'empty' | 'error';

export interface ConditionalCompileOptions {
  /**
   * Inline feature flag values. Merged on top of any loaded config file.
   */
  featureFlags?: FeatureFlags;

  /**
   * Map of flag name to glob patterns (or RegExps) for files/directories that
   * are only included when the flag is `true`.
   */
  includeDirByFlag?: IncludeDirByFlag;

  /**
   * Path to a feature-flags config file (relative to `root` or absolute).
   * Defaults to auto-detecting `config/feature-flags.{mjs,js,cjs}`.
   * Set to `false` to disable config file loading.
   */
  configFile?: string | false;

  /**
   * Environment name passed to the config file factory function.
   * Defaults to `process.env.FEATURE_FLAGS_ENV || process.env.EMBER_ENV || mode || 'development'`.
   */
  environment?: string;

  /**
   * Project root directory used to resolve `configFile`, `includeDirByFlag`, and `dts`.
   * Defaults to Vite's resolved root or `process.cwd()`.
   */
  root?: string;

  /**
   * Virtual module specifiers that expose the typed feature flags.
   * Defaults to `['ember-cli-conditional-compile/flags', 'virtual:feature-flags']`.
   */
  moduleSpecifiers?: string[];

  /**
   * Behavior when a file matched by `includeDirByFlag` for a disabled flag is imported:
   * - `'empty'` (default): resolves to an empty ESM module so its code never enters the bundle.
   * - `'error'`: fails the build with an error identifying the importer and disabled flag.
   */
  excludedFileBehavior?: ExcludedFileBehavior;

  /**
   * Generate a TypeScript declaration file (`.d.ts`) augmenting the flag modules.
   * - `true`: writes `types/feature-flags.d.ts` relative to `root`
   * - `string`: custom path relative to `root` (or absolute)
   * - `false`: disables `.d.ts` generation
   */
  dts?: boolean | string;

  /**
   * Support legacy `.hbs` `{{#if-flag}}` / `{{#unless-flag}}` and
   * `{{#if-flag-NAME}}` / `{{#unless-flag-NAME}}` helpers in the Glimmer AST transform.
   * Defaults to `true`.
   */
  legacyHelpers?: boolean;
}

export interface ResolvedConditionalCompileConfig {
  featureFlags: FeatureFlags;
  includeDirByFlag: IncludeDirByFlag;
  environment: string;
  root: string;
  configFilePath: string | null;
  moduleSpecifiers: string[];
  excludedFileBehavior: ExcludedFileBehavior;
  dts: string | false;
  legacyHelpers: boolean;
}
