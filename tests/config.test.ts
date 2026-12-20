import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { resolveConfig } from '../src/config.js';
import { generateDtsContent, writeDtsFile } from '../src/dts.js';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-config-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('resolveConfig', () => {
  it('resolves inline feature flags without a config file', () => {
    const root = makeTempDir();
    const config = resolveConfig({
      root,
      featureFlags: { ENABLE_FOO: true, ENABLE_BAR: false },
    });

    expect(config.featureFlags).toEqual({ ENABLE_FOO: true, ENABLE_BAR: false });
    expect(config.configFilePath).toBeNull();
    expect(config.excludedFileBehavior).toBe('empty');
    expect(config.legacyHelpers).toBe(true);
  });

  it('auto-loads config/feature-flags.cjs and passes environment', () => {
    const root = makeTempDir();
    fs.mkdirSync(path.join(root, 'config'), { recursive: true });
    fs.writeFileSync(
      path.join(root, 'config/feature-flags.cjs'),
      `module.exports = function (env) {
        return {
          featureFlags: {
            ENABLE_FOO: env !== 'production',
            ENABLE_BETA: env === 'beta',
          },
          includeDirByFlag: {
            ENABLE_FOO: ['pods/foo/**'],
          },
        };
      };`,
    );

    const devConfig = resolveConfig({ root, environment: 'development' });
    expect(devConfig.featureFlags).toEqual({
      ENABLE_FOO: true,
      ENABLE_BETA: false,
    });

    const prodConfig = resolveConfig({ root, environment: 'production' });
    expect(prodConfig.featureFlags).toEqual({
      ENABLE_FOO: false,
      ENABLE_BETA: false,
    });

    const betaConfig = resolveConfig({ root, environment: 'beta' });
    expect(betaConfig.featureFlags).toEqual({
      ENABLE_FOO: true,
      ENABLE_BETA: true,
    });
  });

  it('merges inline overrides on top of config file values', () => {
    const root = makeTempDir();
    fs.mkdirSync(path.join(root, 'config'), { recursive: true });
    fs.writeFileSync(
      path.join(root, 'config/feature-flags.mjs'),
      `export default function () {
        return {
          featureFlags: { ENABLE_FOO: false, ENABLE_BAR: true },
        };
      }`,
    );

    const config = resolveConfig({
      root,
      featureFlags: { ENABLE_FOO: true },
    });

    expect(config.featureFlags).toEqual({ ENABLE_FOO: true, ENABLE_BAR: true });
  });

  it('validates flag names, boolean values, and includeDirByFlag keys', () => {
    const root = makeTempDir();

    expect(() =>
      resolveConfig({
        root,
        featureFlags: { 'bad-name': true },
      }),
    ).toThrow(/valid JavaScript identifiers/);

    expect(() =>
      resolveConfig({
        root,
        // @ts-expect-error testing runtime validation
        featureFlags: { ENABLE_FOO: 'yes' },
      }),
    ).toThrow(/must be a boolean/);

    expect(() =>
      resolveConfig({
        root,
        featureFlags: { ENABLE_FOO: true },
        includeDirByFlag: { ENABLE_TYPO: ['foo/**'] },
      }),
    ).toThrow(/unknown feature flag "ENABLE_TYPO"/);

    expect(() =>
      resolveConfig({
        root,
        configFile: 'config/does-not-exist.js',
      }),
    ).toThrow(/Config file not found/);
  });
});

describe('dts generation', () => {
  it('generates sorted module augmentations and avoids redundant writes', () => {
    const root = makeTempDir();
    const dtsPath = path.join(root, 'types/feature-flags.d.ts');
    const flags = { ENABLE_Z: false, ENABLE_A: true };
    const specifiers = [
      'ember-cli-conditional-compile/flags',
      'virtual:feature-flags',
    ];

    const content = generateDtsContent(flags, specifiers);
    expect(content).toContain("declare module 'ember-cli-conditional-compile/flags'");
    expect(content).toContain("declare module 'virtual:feature-flags'");
    expect(content.indexOf('ENABLE_A')).toBeLessThan(content.indexOf('ENABLE_Z'));

    expect(writeDtsFile(dtsPath, flags, specifiers)).toBe(true);
    expect(fs.readFileSync(dtsPath, 'utf8')).toBe(content);
    // Second write with identical content is a no-op
    expect(writeDtsFile(dtsPath, flags, specifiers)).toBe(false);
  });
});
