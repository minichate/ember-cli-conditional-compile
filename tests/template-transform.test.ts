import { preprocess, print } from '@glimmer/syntax';
import { describe, expect, it } from 'vitest';
import { createTemplateTransform } from '../src/template-transform.js';
import type { FeatureFlags } from '../src/types.js';

function compileTemplate(
  template: string,
  featureFlags: FeatureFlags,
  options: { strictMode?: boolean; legacyHelpers?: boolean } = {},
): string {
  const transform = createTemplateTransform({
    configFile: false,
    featureFlags,
    legacyHelpers: options.legacyHelpers,
  });

  const ast = preprocess(template, {
    strictMode: options.strictMode ?? false,
    plugins: {
      ast: [
        (env) =>
          transform({
            ...env,
            // Pass strictMode flag as ember-template-compiler does
            strictMode: options.strictMode ?? false,
          } as Parameters<typeof transform>[0]),
      ],
    },
  });

  return print(ast).trim();
}

describe('createTemplateTransform — modern strict-mode (.gjs / .gts)', () => {
  it('folds {{#if FLAG}} and strips unreachable branches completely', () => {
    const tpl = `{{#if ENABLE_FOO}}<NewWidget />{{else}}<OldWidget />{{/if}}`;

    expect(
      compileTemplate(tpl, { ENABLE_FOO: true }, { strictMode: true }),
    ).toBe('<NewWidget />');

    expect(
      compileTemplate(tpl, { ENABLE_FOO: false }, { strictMode: true }),
    ).toBe('<OldWidget />');
  });

  it('folds {{#unless FLAG}} and removes empty false blocks completely', () => {
    const tpl = `<div>{{#unless ENABLE_FOO}}<Fallback />{{/unless}}{{#if ENABLE_BAR}}<Hidden />{{/if}}</div>`;

    expect(
      compileTemplate(
        tpl,
        { ENABLE_FOO: false, ENABLE_BAR: false },
        { strictMode: true },
      ),
    ).toBe('<div><Fallback /></div>');

    expect(
      compileTemplate(
        tpl,
        { ENABLE_FOO: true, ENABLE_BAR: false },
        { strictMode: true },
      ),
    ).toBe('<div></div>');
  });

  it('handles nested strict-mode flags and inline mustache/subexpression forms', () => {
    const tpl = `{{#if ENABLE_FOO}}<div class={{if ENABLE_BAR "beta" "stable"}}>{{if ENABLE_BAR "Beta" "Stable"}}</div>{{/if}}`;

    expect(
      compileTemplate(
        tpl,
        { ENABLE_FOO: true, ENABLE_BAR: false },
        { strictMode: true },
      ),
    ).toBe('<div class={{"stable"}}>{{"Stable"}}</div>');
  });

  it('does NOT fold bare {{#if FLAG}} in loose-mode .hbs templates', () => {
    const tpl = `{{#if ENABLE_FOO}}<p>Runtime prop</p>{{/if}}`;
    expect(
      compileTemplate(tpl, { ENABLE_FOO: false }, { strictMode: false }),
    ).toBe(tpl);
  });
});

describe('createTemplateTransform — legacy .hbs helpers', () => {
  it('folds {{#if-flag}} and {{#unless-flag}} (identifier and string literal)', () => {
    const tpl = `
      {{#if-flag ENABLE_FOO}}<p class="foo">on</p>{{else}}<p class="foo">off</p>{{/if-flag}}
      {{#unless-flag "ENABLE_BAR"}}<p class="bar">off</p>{{/unless-flag}}
    `;

    const result = compileTemplate(tpl, { ENABLE_FOO: true, ENABLE_BAR: false });
    expect(result).toContain('<p class="foo">on</p>');
    expect(result).not.toContain('off</p>\n      <p class="foo">');
    expect(result).not.toContain('if-flag');
    expect(result).toContain('<p class="bar">off</p>');
    expect(result).not.toContain('unless-flag');
  });

  it('folds legacy {{#if-flag-NAME}} and {{#unless-flag-NAME}}', () => {
    const tpl = `{{#if-flag-ENABLE_FOO}}<span>yes</span>{{else}}<span>no</span>{{/if-flag-ENABLE_FOO}}{{#unless-flag-ENABLE_BAR}}<em>hidden</em>{{/unless-flag-ENABLE_BAR}}`;

    expect(
      compileTemplate(tpl, { ENABLE_FOO: false, ENABLE_BAR: true }),
    ).toBe('<span>no</span>');
  });

  it('throws on unknown flags in legacy helpers', () => {
    expect(() =>
      compileTemplate(`{{#if-flag ENABLE_NOPE}}hi{{/if-flag}}`, {
        ENABLE_FOO: true,
      }),
    ).toThrow(/Unknown feature flag "ENABLE_NOPE"/);

    expect(() =>
      compileTemplate(`{{#if-flag-ENABLE_NOPE}}hi{{/if-flag-ENABLE_NOPE}}`, {
        ENABLE_FOO: true,
      }),
    ).toThrow(/Unknown feature flag "ENABLE_NOPE"/);
  });

  it('leaves legacy helpers untouched when legacyHelpers is false', () => {
    const tpl = `{{#if-flag ENABLE_FOO}}hi{{/if-flag}}`;
    expect(
      compileTemplate(tpl, { ENABLE_FOO: true }, { legacyHelpers: false }),
    ).toBe(tpl);
  });
});
