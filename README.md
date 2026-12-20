# ember-cli-conditional-compile

Build-time conditional compilation and typed feature flags for modern **Vite + Embroider** Ember apps (Ember 6+).

Code and templates behind disabled feature flags are statically eliminated at build time and tree-shaken out of your production bundles.

## Features

- **Typed ESM flag imports** (`import { ENABLE_FOO } from 'ember-cli-conditional-compile/flags'` or `'virtual:feature-flags'`) with auto-generated `.d.ts` declarations.
- **Zero-overhead dead-code elimination & tree-shaking** via Vite/Rollup and an optional Babel plugin.
- **Glimmer template AST transform** supporting:
  - Modern strict-mode `.gjs` / `.gts` static folding (`{{#if ENABLE_FOO}}`, `{{#unless ENABLE_FOO}}`, `{{if ENABLE_FOO ...}}`, `(if ENABLE_FOO ...)`).
  - Legacy `.hbs` block and inline helpers (`{{#if-flag ENABLE_FOO}}`, `{{#unless-flag ENABLE_FOO}}`, `{{#if-flag-ENABLE_FOO}}`, `{{#unless-flag-ENABLE_FOO}}`).
- **Hard file/directory exclusion (`includeDirByFlag`)** via Vite's resolver, with `'empty'` (stub out) or `'error'` (fail the build on accidental import) modes.
- **Build-time validation** against unknown/misspelled flags, non-boolean values, and reassignments.
- **Dev-server hot reload** when `config/feature-flags.{mjs,js,cjs}` changes.

## Installation

```bash
npm install -D ember-cli-conditional-compile
```

## Quick Start

### 1. Define your flags (`config/feature-flags.mjs`)

```js
export default function (environment) {
  const isProd = environment === 'production';

  return {
    featureFlags: {
      ENABLE_NEW_DASHBOARD: !isProd,
      ENABLE_BETA_EXPERIMENTS: environment === 'beta',
    },
    includeDirByFlag: {
      ENABLE_NEW_DASHBOARD: ['app/components/new-dashboard/**'],
    },
  };
}
```

Set `FEATURE_FLAGS_ENV=beta` (or `EMBER_ENV`) to target custom environments beyond Vite's `development` / `production` modes.

### 2. Add the Vite plugin (`vite.config.mjs`)

```js
import { defineConfig } from 'vite';
import { ember, classicEmberSupport } from '@embroider/vite';
import { babel } from '@rollup/plugin-babel';
import { conditionalCompile } from 'ember-cli-conditional-compile/vite';

export default defineConfig({
  plugins: [
    conditionalCompile({
      // Auto-loads config/feature-flags.{mjs,js,cjs} by default
      // dts: 'types/feature-flags.d.ts', // true by default
      // excludedFileBehavior: 'error',   // 'empty' (default) or 'error'
    }),
    classicEmberSupport(),
    ember(),
    babel({ babelHelpers: 'runtime', extensions: ['.gjs', '.gts', '.js', '.ts'] }),
  ],
});
```

### 3. Wire up the Babel + template transform (`babel.config.mjs`)

```js
import { buildConditionalCompile } from 'ember-cli-conditional-compile/babel';

const cc = buildConditionalCompile();

export default {
  plugins: [
    [
      'babel-plugin-ember-template-compilation',
      {
        transforms: [cc.templateTransform],
      },
    ],
    cc.babelPlugin,
  ],
};
```

## Usage

### In JavaScript / TypeScript

```ts
import { ENABLE_NEW_DASHBOARD } from 'ember-cli-conditional-compile/flags';
import { NewDashboard } from './new-dashboard';

if (ENABLE_NEW_DASHBOARD) {
  // Eliminated & NewDashboard tree-shaken when ENABLE_NEW_DASHBOARD is false
  mount(NewDashboard);
}
```

You can also import from `'virtual:feature-flags'` (both specifiers are supported out of the box).

### In `.gjs` / `.gts` (strict-mode templates)

```gjs
import { ENABLE_NEW_DASHBOARD } from 'ember-cli-conditional-compile/flags';
import NewDashboard from './new-dashboard';
import LegacyDashboard from './legacy-dashboard';

<template>
  {{#if ENABLE_NEW_DASHBOARD}}
    <NewDashboard />
  {{else}}
    <LegacyDashboard />
  {{/if}}
</template>
```

When `ENABLE_NEW_DASHBOARD` is `false`, the template compiles down to `<LegacyDashboard />` directly—`NewDashboard` is dropped from the template scope and tree-shaken out of the bundle.

### In legacy `.hbs` templates

```hbs
{{#if-flag ENABLE_NEW_DASHBOARD}}
  <NewDashboard />
{{else}}
  <LegacyDashboard />
{{/if-flag}}
```

`{{#unless-flag}}`, `{{#if-flag-NAME}}`, `{{#unless-flag-NAME}}`, and inline mustache/subexpression forms are also supported (disable with `legacyHelpers: false`).

## TypeScript Support

By default, the Vite plugin writes `types/feature-flags.d.ts` whenever your config is loaded or updated:

```ts
declare module 'ember-cli-conditional-compile/flags' {
  export const ENABLE_BETA_EXPERIMENTS: boolean;
  export const ENABLE_NEW_DASHBOARD: boolean;
}
```

Flags are intentionally typed as `boolean` so both branches type-check across all environments while still catching typos and unknown flags at compile time.

## Upgrading from v2.x

1. **Broccoli → Vite**: Remove the v1 addon hooks and register `conditionalCompile()` in `vite.config.mjs` and `buildConditionalCompile()` in `babel.config.mjs`.
2. **Global constants → Typed ESM imports**: Replace bare `if (ENABLE_FOO)` globals with `import { ENABLE_FOO } from 'ember-cli-conditional-compile/flags'`.
3. **`config/environment.js` → `config/feature-flags.mjs`**: Move `featureFlags` / `includeDirByFlag` into `config/feature-flags.mjs` (or pass them inline to the Vite/Babel plugins). Existing `app/`-relative `includeDirByFlag` patterns like `pods/foo/**` continue to work.
4. **Templates**: Existing `.hbs` `{{#if-flag}}` / `{{#unless-flag}}` helpers continue to work; in `.gjs`/`.gts` you can use standard `{{#if ENABLE_FOO}}` with an imported flag.

## License

MIT — originally created by the FreshBooks developers.
