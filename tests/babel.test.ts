import { transformSync } from '@babel/core';
import { describe, expect, it } from 'vitest';
import { createBabelPlugin } from '../src/babel.js';
import type { FeatureFlags } from '../src/types.js';

function transform(code: string, featureFlags: FeatureFlags): string {
  const plugin = createBabelPlugin({
    configFile: false,
    featureFlags,
  });

  const result = transformSync(code, {
    filename: 'app/routes/application.js',
    plugins: [plugin],
    configFile: false,
    babelrc: false,
  });

  return result?.code ?? '';
}

describe('createBabelPlugin', () => {
  it('inlines named flag imports, strips dead branches, and removes the import', () => {
    const input = `
      import { ENABLE_FOO, ENABLE_BAR } from 'ember-cli-conditional-compile/flags';

      if (ENABLE_FOO) {
        console.log('foo enabled');
      } else {
        console.log('foo disabled');
      }

      if (ENABLE_BAR) {
        console.log('bar enabled');
      }
    `;

    const output = transform(input, { ENABLE_FOO: true, ENABLE_BAR: false });

    expect(output).not.toContain('ember-cli-conditional-compile/flags');
    expect(output).toContain("console.log('foo enabled')");
    expect(output).not.toContain('foo disabled');
    expect(output).not.toContain('bar enabled');
  });

  it('supports virtual:feature-flags, aliases, ternaries, and logical expressions', () => {
    const input = `
      import { ENABLE_FOO as hasFoo, ENABLE_BAR as hasBar } from 'virtual:feature-flags';

      export const label = hasFoo ? 'new' : 'old';
      export const negated = !hasBar ? 'fallback' : 'active';
      export const guarded = hasBar && expensiveCall();
      export const fallback = hasFoo || computeDefault();
    `;

    const output = transform(input, { ENABLE_FOO: true, ENABLE_BAR: false });

    expect(output).not.toContain('virtual:feature-flags');
    expect(output).toContain("export const label = 'new';");
    expect(output).toContain("export const negated = 'fallback';");
    expect(output).toContain('export const guarded = false;');
    expect(output).not.toContain('expensiveCall');
    expect(output).toContain('export const fallback = true;');
    expect(output).not.toContain('computeDefault');
  });

  it('supports namespace imports with static property access', () => {
    const input = `
      import * as flags from 'ember-cli-conditional-compile/flags';

      export const active = flags.ENABLE_FOO;
      if (flags.ENABLE_BAR) {
        deadCode();
      }
    `;

    const output = transform(input, { ENABLE_FOO: true, ENABLE_BAR: false });

    expect(output).not.toContain('ember-cli-conditional-compile/flags');
    expect(output).toContain('export const active = true;');
    expect(output).not.toContain('deadCode');
  });

  it('preserves block scoping when kept branch contains lexical declarations', () => {
    const input = `
      import { ENABLE_FOO } from 'ember-cli-conditional-compile/flags';

      const x = 1;
      if (ENABLE_FOO) {
        const x = 2;
        console.log(x);
      }
    `;

    const output = transform(input, { ENABLE_FOO: true });
    expect(output).toContain('{\n  const x = 2;');
  });

  it('throws a clear error on unknown feature flags', () => {
    const input = `
      import { ENABLE_TYPO } from 'ember-cli-conditional-compile/flags';
      console.log(ENABLE_TYPO);
    `;

    expect(() => transform(input, { ENABLE_FOO: true })).toThrow(
      /Unknown feature flag "ENABLE_TYPO"/,
    );
  });

  it('throws on default imports and flag reassignments', () => {
    expect(() =>
      transform(
        `import flags from 'ember-cli-conditional-compile/flags'; console.log(flags);`,
        { ENABLE_FOO: true },
      ),
    ).toThrow(/Default imports/);

    expect(() =>
      transform(
        `import { ENABLE_FOO } from 'ember-cli-conditional-compile/flags'; ENABLE_FOO = false;`,
        { ENABLE_FOO: true },
      ),
    ).toThrow(/cannot be reassigned/);
  });
});
