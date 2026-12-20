import fs from 'node:fs';
import path from 'node:path';
import picomatch from 'picomatch';
import type { Plugin, ResolvedConfig, ViteDevServer } from 'vite';
import { resolveConfig } from './config.js';
import { writeDtsFile } from './dts.js';
import type {
  ConditionalCompileOptions,
  FlagPattern,
  ResolvedConditionalCompileConfig,
} from './types.js';

const VIRTUAL_FLAGS_ID = '\0ember-cli-conditional-compile:flags';
const EXCLUDED_STUB_PREFIX = '\0ember-cli-conditional-compile:excluded:';

interface DisabledFlagMatcher {
  flag: string;
  matchers: Array<(relPath: string) => boolean>;
}

function compilePattern(pattern: FlagPattern): (relPath: string) => boolean {
  if (pattern instanceof RegExp) {
    return (relPath: string) => pattern.test(relPath);
  }
  const normalized = pattern.replace(/^\.?\//, '');
  const isMatch = picomatch(normalized, { dot: true });
  return (relPath: string) => isMatch(relPath);
}

function buildDisabledMatchers(
  config: ResolvedConditionalCompileConfig,
): DisabledFlagMatcher[] {
  const result: DisabledFlagMatcher[] = [];

  for (const [flag, patterns] of Object.entries(config.includeDirByFlag)) {
    if (config.featureFlags[flag] === false && patterns.length > 0) {
      result.push({
        flag,
        matchers: patterns.map(compilePattern),
      });
    }
  }

  return result;
}

function safeRealpath(filePath: string): string {
  try {
    return fs.realpathSync(filePath);
  } catch {
    return filePath;
  }
}

function findDisabledFlagForFile(
  fileId: string,
  root: string,
  disabledMatchers: readonly DisabledFlagMatcher[],
): { flag: string; relPath: string } | null {
  const cleanId = fileId.split('?')[0]?.split('#')[0] ?? fileId;
  if (!path.isAbsolute(cleanId)) {
    return null;
  }

  const normalizedRoot = safeRealpath(root);
  const normalizedId = safeRealpath(cleanId);

  const relPath = path.relative(normalizedRoot, normalizedId).split(path.sep).join('/');
  if (relPath.startsWith('..')) {
    return null;
  }

  // Also test `app/`-stripped path so v2 patterns like `pods/foo/**` keep working
  const candidates = relPath.startsWith('app/')
    ? [relPath, relPath.slice(4)]
    : [relPath];

  for (const entry of disabledMatchers) {
    for (const matcher of entry.matchers) {
      if (candidates.some((candidate) => matcher(candidate))) {
        return { flag: entry.flag, relPath };
      }
    }
  }

  return null;
}

function generateVirtualFlagsModule(
  config: ResolvedConditionalCompileConfig,
): string {
  const lines = Object.keys(config.featureFlags)
    .sort()
    .map((flag) => `export const ${flag} = ${Boolean(config.featureFlags[flag])};`);

  return lines.length > 0 ? `${lines.join('\n')}\n` : 'export {};\n';
}

export function conditionalCompile(
  options: ConditionalCompileOptions = {},
): Plugin {
  let viteConfig: ResolvedConfig;
  let config: ResolvedConditionalCompileConfig;
  let specifierSet: Set<string>;
  let disabledMatchers: DisabledFlagMatcher[] = [];

  function refreshConfig(): void {
    const resolvedEnv =
      options.environment ??
      process.env.FEATURE_FLAGS_ENV ??
      process.env.EMBER_ENV ??
      (viteConfig.mode !== 'development'
        ? viteConfig.mode
        : (process.env.NODE_ENV ?? viteConfig.mode));

    config = resolveConfig({
      ...options,
      root: options.root ?? viteConfig.root,
      environment: resolvedEnv,
      dts: options.dts ?? true,
    });
    specifierSet = new Set(config.moduleSpecifiers);
    disabledMatchers = buildDisabledMatchers(config);

    if (config.dts) {
      writeDtsFile(config.dts, config.featureFlags, config.moduleSpecifiers);
    }
  }

  return {
    name: 'ember-cli-conditional-compile',
    enforce: 'pre',

    configResolved(resolved) {
      viteConfig = resolved;
      refreshConfig();
    },

    configureServer(server: ViteDevServer) {
      if (!config.configFilePath) return;

      const configPath = config.configFilePath;
      server.watcher.add(configPath);
      server.watcher.on('change', (changedFile) => {
        if (path.resolve(changedFile) !== configPath) return;

        refreshConfig();
        const mod = server.moduleGraph.getModuleById(VIRTUAL_FLAGS_ID);
        if (mod) {
          server.moduleGraph.invalidateModule(mod);
        }
        server.ws.send({ type: 'full-reload' });
      });
    },

    async resolveId(source, importer, resolveOptions) {
      if (specifierSet.has(source)) {
        return VIRTUAL_FLAGS_ID;
      }

      if (
        disabledMatchers.length === 0 ||
        source.startsWith('\0') ||
        source.startsWith('virtual:')
      ) {
        return null;
      }

      const resolved = await this.resolve(source, importer, {
        ...resolveOptions,
        skipSelf: true,
      });

      if (!resolved || resolved.external) {
        return null;
      }

      const match = findDisabledFlagForFile(
        resolved.id,
        config.root,
        disabledMatchers,
      );

      if (!match) {
        return null;
      }

      if (config.excludedFileBehavior === 'error') {
        const importerLabel = importer
          ? path.relative(config.root, importer).split(path.sep).join('/')
          : '<entry>';
        this.error(
          `[ember-cli-conditional-compile] Cannot import "${match.relPath}" (from "${importerLabel}") because feature flag "${match.flag}" is disabled.`,
        );
      }

      return `${EXCLUDED_STUB_PREFIX}${resolved.id}`;
    },

    load(id) {
      if (id === VIRTUAL_FLAGS_ID) {
        return generateVirtualFlagsModule(config);
      }

      if (id.startsWith(EXCLUDED_STUB_PREFIX)) {
        return 'export default undefined;\n';
      }

      return null;
    },
  };
}

export { resolveConfig } from './config.js';
export { generateDtsContent, writeDtsFile } from './dts.js';
export type * from './types.js';
