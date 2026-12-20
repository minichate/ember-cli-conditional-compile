import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import type {
  ConditionalCompileOptions,
  FeatureFlags,
  FeatureFlagsConfig,
  FeatureFlagsConfigFactory,
  IncludeDirByFlag,
  ResolvedConditionalCompileConfig,
} from './types.js';

export const DEFAULT_MODULE_SPECIFIERS = [
  'ember-cli-conditional-compile/flags',
  'virtual:feature-flags',
] as const;

const DEFAULT_CONFIG_CANDIDATES = [
  'config/feature-flags.mjs',
  'config/feature-flags.js',
  'config/feature-flags.cjs',
] as const;

const nodeRequire = createRequire(import.meta.url);

export function resolveConfigFilePath(
  root: string,
  configFile?: string | false,
): string | null {
  if (configFile === false) {
    return null;
  }

  if (typeof configFile === 'string') {
    const resolved = path.isAbsolute(configFile)
      ? configFile
      : path.resolve(root, configFile);
    if (!fs.existsSync(resolved)) {
      throw new Error(
        `[ember-cli-conditional-compile] Config file not found: ${resolved}`,
      );
    }
    return resolved;
  }

  for (const candidate of DEFAULT_CONFIG_CANDIDATES) {
    const resolved = path.resolve(root, candidate);
    if (fs.existsSync(resolved)) {
      return resolved;
    }
  }

  return null;
}

function loadConfigModuleSync(
  configFilePath: string,
  environment: string,
): FeatureFlagsConfig {
  // Bust require cache so dev-server reloads pick up edits to the config file
  try {
    const resolved = nodeRequire.resolve(configFilePath);
    delete nodeRequire.cache[resolved];
  } catch {
    // Ignore if not cached
  }

  const loaded: unknown = nodeRequire(configFilePath);
  const exported =
    loaded && typeof loaded === 'object' && 'default' in loaded
      ? (loaded as { default: unknown }).default
      : loaded;

  if (typeof exported === 'function') {
    return (exported as FeatureFlagsConfigFactory)(environment);
  }

  if (exported && typeof exported === 'object') {
    return exported as FeatureFlagsConfig;
  }

  throw new Error(
    `[ember-cli-conditional-compile] Config file "${configFilePath}" must export a function or config object.`,
  );
}

function validateFeatureFlags(featureFlags: FeatureFlags): void {
  for (const [name, value] of Object.entries(featureFlags)) {
    if (!/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name)) {
      throw new Error(
        `[ember-cli-conditional-compile] Invalid feature flag name "${name}". Flag names must be valid JavaScript identifiers.`,
      );
    }
    if (typeof value !== 'boolean') {
      throw new Error(
        `[ember-cli-conditional-compile] Feature flag "${name}" must be a boolean, received ${typeof value}.`,
      );
    }
  }
}

function validateIncludeDirByFlag(
  includeDirByFlag: IncludeDirByFlag,
  featureFlags: FeatureFlags,
): void {
  for (const [flag, patterns] of Object.entries(includeDirByFlag)) {
    if (!(flag in featureFlags)) {
      throw new Error(
        `[ember-cli-conditional-compile] includeDirByFlag references unknown feature flag "${flag}".`,
      );
    }
    if (!Array.isArray(patterns)) {
      throw new Error(
        `[ember-cli-conditional-compile] includeDirByFlag["${flag}"] must be an array of glob strings or RegExps.`,
      );
    }
  }
}

export function resolveConfig(
  options: ConditionalCompileOptions = {},
): ResolvedConditionalCompileConfig {
  const root = options.root ? path.resolve(options.root) : process.cwd();
  const environment =
    options.environment ??
    process.env.FEATURE_FLAGS_ENV ??
    process.env.EMBER_ENV ??
    process.env.NODE_ENV ??
    'development';

  const configFilePath = resolveConfigFilePath(root, options.configFile);

  let fileConfig: Partial<FeatureFlagsConfig> = {};
  if (configFilePath) {
    fileConfig = loadConfigModuleSync(configFilePath, environment) ?? {};
  }

  const featureFlags: FeatureFlags = {
    ...(fileConfig.featureFlags ?? {}),
    ...(options.featureFlags ?? {}),
  };

  const includeDirByFlag: IncludeDirByFlag = {
    ...(fileConfig.includeDirByFlag ?? {}),
    ...(options.includeDirByFlag ?? {}),
  };

  validateFeatureFlags(featureFlags);
  validateIncludeDirByFlag(includeDirByFlag, featureFlags);

  const moduleSpecifiers =
    options.moduleSpecifiers && options.moduleSpecifiers.length > 0
      ? [...options.moduleSpecifiers]
      : [...DEFAULT_MODULE_SPECIFIERS];

  let dts: string | false = false;
  if (options.dts === true) {
    dts = path.resolve(root, 'types/feature-flags.d.ts');
  } else if (typeof options.dts === 'string') {
    dts = path.isAbsolute(options.dts)
      ? options.dts
      : path.resolve(root, options.dts);
  }

  return {
    featureFlags,
    includeDirByFlag,
    environment,
    root,
    configFilePath,
    moduleSpecifiers,
    excludedFileBehavior: options.excludedFileBehavior ?? 'empty',
    dts,
    legacyHelpers: options.legacyHelpers ?? true,
  };
}
