import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build } from 'vite';
import { afterEach, describe, expect, it } from 'vitest';
import { conditionalCompile } from '../src/vite.js';
import type { ConditionalCompileOptions } from '../src/types.js';

const tempDirs: string[] = [];

function createFixture(files: Record<string, string>): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-vite-test-'));
  tempDirs.push(root);

  for (const [relPath, content] of Object.entries(files)) {
    const fullPath = path.join(root, relPath);
    fs.mkdirSync(path.dirname(fullPath), { recursive: true });
    fs.writeFileSync(fullPath, content, 'utf8');
  }

  return root;
}

async function buildFixture(
  root: string,
  pluginOptions: ConditionalCompileOptions = {},
  mode = 'production',
): Promise<string> {
  const result = await build({
    root,
    mode,
    logLevel: 'silent',
    plugins: [conditionalCompile(pluginOptions)],
    build: {
      write: false,
      minify: false,
      lib: {
        entry: path.resolve(root, 'app/main.js'),
        formats: ['es'],
      },
    },
  });

  const outputs = Array.isArray(result) ? result : [result];
  const chunks = outputs.flatMap((o) => ('output' in o ? o.output : []));
  return chunks
    .filter((c) => c.type === 'chunk')
    .map((c) => c.code)
    .join('\n');
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('conditionalCompile Vite plugin', () => {
  it('inlines virtual flags and tree-shakes unreachable feature modules', async () => {
    const root = createFixture({
      'app/secret-feature.js': `export function secretFeature() { return 'SECRET_CODE_LEAK'; }`,
      'app/public-feature.js': `export function publicFeature() { return 'PUBLIC_CODE_OK'; }`,
      'app/main.js': `
        import { ENABLE_SECRET, ENABLE_PUBLIC } from 'ember-cli-conditional-compile/flags';
        import { secretFeature } from './secret-feature.js';
        import { publicFeature } from './public-feature.js';

        export function run() {
          const results = [];
          if (ENABLE_SECRET) {
            results.push(secretFeature());
          }
          if (ENABLE_PUBLIC) {
            results.push(publicFeature());
          }
          return results;
        }
      `,
    });

    const code = await buildFixture(root, {
      configFile: false,
      featureFlags: { ENABLE_SECRET: false, ENABLE_PUBLIC: true },
    });

    expect(code).toContain('PUBLIC_CODE_OK');
    expect(code).not.toContain('SECRET_CODE_LEAK');
    expect(code).not.toContain('secretFeature');

    // Also verifies default .d.ts generation
    const dtsPath = path.join(root, 'types/feature-flags.d.ts');
    expect(fs.existsSync(dtsPath)).toBe(true);
    const dts = fs.readFileSync(dtsPath, 'utf8');
    expect(dts).toContain('export const ENABLE_PUBLIC: boolean;');
    expect(dts).toContain('export const ENABLE_SECRET: boolean;');
  });

  it('supports virtual:feature-flags and auto-loads config/feature-flags.mjs by Vite mode', async () => {
    const root = createFixture({
      'config/feature-flags.mjs': `
        export default function (env) {
          return {
            featureFlags: {
              ENABLE_DEV_TOOLS: env !== 'production',
            },
          };
        }
      `,
      'app/main.js': `
        import { ENABLE_DEV_TOOLS } from 'virtual:feature-flags';
        export const modeLabel = ENABLE_DEV_TOOLS ? 'DEV_TOOLS_ACTIVE' : 'PROD_CLEAN';
      `,
    });

    const prodCode = await buildFixture(root, { dts: false }, 'production');
    expect(prodCode).toContain('PROD_CLEAN');
    expect(prodCode).not.toContain('DEV_TOOLS_ACTIVE');

    const devCode = await buildFixture(root, { dts: false }, 'development');
    expect(devCode).toContain('DEV_TOOLS_ACTIVE');
    expect(devCode).not.toContain('PROD_CLEAN');
  });

  it('excludes files matching includeDirByFlag in empty mode (including app/-relative v2 globs)', async () => {
    const root = createFixture({
      'app/pods/secret/widget.js': `export default function () { return 'TOP_SECRET_POD'; }`,
      'app/main.js': `
        import secretWidget from './pods/secret/widget.js';
        export const widget = secretWidget;
      `,
    });

    const code = await buildFixture(root, {
      configFile: false,
      dts: false,
      featureFlags: { ENABLE_SECRET_POD: false },
      includeDirByFlag: {
        ENABLE_SECRET_POD: ['pods/secret/**'],
      },
      excludedFileBehavior: 'empty',
    });

    expect(code).not.toContain('TOP_SECRET_POD');
  });

  it('fails the build when excludedFileBehavior is "error" and a disabled file is imported', async () => {
    const root = createFixture({
      'app/experimental/lab.js': `export const lab = 'LAB_ONLY';`,
      'app/main.js': `
        import { lab } from './experimental/lab.js';
        export const value = lab;
      `,
    });

    await expect(
      buildFixture(root, {
        configFile: false,
        dts: false,
        featureFlags: { ENABLE_LAB: false },
        includeDirByFlag: {
          ENABLE_LAB: ['app/experimental/**'],
        },
        excludedFileBehavior: 'error',
      }),
    ).rejects.toThrow(/Cannot import "app\/experimental\/lab\.js".*feature flag "ENABLE_LAB" is disabled/);
  });
});
