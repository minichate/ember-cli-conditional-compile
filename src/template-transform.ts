import type { AST, ASTPlugin, ASTPluginEnvironment } from '@glimmer/syntax';
import { resolveConfig } from './config.js';
import type { ConditionalCompileOptions, FeatureFlags } from './types.js';

interface ExtendedASTPluginEnvironment extends ASTPluginEnvironment {
  strictMode?: boolean;
  isStrictMode?: boolean;
}

interface ParsedFlagInvocation {
  flagName: string;
  isUnless: boolean;
  /** Index in `params` where consequent value starts (for mustache/subexpression) */
  valueParamOffset: number;
}

function extractFlagNameFromParam(param: AST.Expression | undefined): string | null {
  if (!param) return null;
  if (param.type === 'PathExpression' && !param.this && param.parts.length === 1) {
    return param.original;
  }
  if (param.type === 'StringLiteral') {
    return param.value;
  }
  return null;
}

function parseInvocation(
  path: AST.Expression,
  params: AST.Expression[],
  featureFlags: FeatureFlags,
  legacyHelpers: boolean,
  isStrictMode: boolean,
): ParsedFlagInvocation | null {
  if (path.type !== 'PathExpression' || path.this || path.parts.length !== 1) {
    return null;
  }

  const helperName = path.original;

  // 1. Modern strict-mode `.gjs` / `.gts`: {{#if ENABLE_FOO}} / {{#unless ENABLE_FOO}}
  if (isStrictMode && (helperName === 'if' || helperName === 'unless')) {
    const firstParam = params[0];
    if (
      firstParam &&
      firstParam.type === 'PathExpression' &&
      !firstParam.this &&
      firstParam.parts.length === 1 &&
      firstParam.original in featureFlags
    ) {
      return {
        flagName: firstParam.original,
        isUnless: helperName === 'unless',
        valueParamOffset: 1,
      };
    }
    return null;
  }

  if (!legacyHelpers) {
    return null;
  }

  // 2. Legacy `.hbs`: {{#if-flag ENABLE_FOO}} / {{#unless-flag ENABLE_FOO}}
  if (helperName === 'if-flag' || helperName === 'unless-flag') {
    const flagName = extractFlagNameFromParam(params[0]);
    if (!flagName) {
      throw new Error(
        `[ember-cli-conditional-compile] "${helperName}" requires a feature flag name as its first argument.`,
      );
    }
    if (!(flagName in featureFlags)) {
      throw new Error(
        `[ember-cli-conditional-compile] Unknown feature flag "${flagName}" in "${helperName}".`,
      );
    }
    return {
      flagName,
      isUnless: helperName === 'unless-flag',
      valueParamOffset: 1,
    };
  }

  // 3. Legacy `.hbs`: {{#if-flag-ENABLE_FOO}} / {{#unless-flag-ENABLE_FOO}}
  if (helperName.startsWith('if-flag-')) {
    const flagName = helperName.slice('if-flag-'.length);
    if (!(flagName in featureFlags)) {
      throw new Error(
        `[ember-cli-conditional-compile] Unknown feature flag "${flagName}" in "${helperName}".`,
      );
    }
    return {
      flagName,
      isUnless: false,
      valueParamOffset: 0,
    };
  }

  if (helperName.startsWith('unless-flag-')) {
    const flagName = helperName.slice('unless-flag-'.length);
    if (!(flagName in featureFlags)) {
      throw new Error(
        `[ember-cli-conditional-compile] Unknown feature flag "${flagName}" in "${helperName}".`,
      );
    }
    return {
      flagName,
      isUnless: true,
      valueParamOffset: 0,
    };
  }

  return null;
}

export function createTemplateTransform(
  options: ConditionalCompileOptions = {},
): (env: ASTPluginEnvironment) => ASTPlugin {
  const config = resolveConfig(options);
  const { featureFlags, legacyHelpers } = config;

  return function conditionalCompileTemplateTransform(
    rawEnv: ASTPluginEnvironment,
  ): ASTPlugin {
    const env = rawEnv as ExtendedASTPluginEnvironment;
    const b = env.syntax.builders;
    const isStrictMode = Boolean(env.strictMode ?? env.isStrictMode);

    return {
      name: 'ember-cli-conditional-compile-template',
      visitor: {
        BlockStatement: {
          exit(node: AST.BlockStatement) {
            const parsed = parseInvocation(
              node.path,
              node.params,
              featureFlags,
              legacyHelpers,
              isStrictMode,
            );
            if (!parsed) return;

            const rawValue = Boolean(featureFlags[parsed.flagName]);
            const keepConsequent = parsed.isUnless ? !rawValue : rawValue;

            if (keepConsequent) {
              return node.program.body;
            }

            if (node.inverse) {
              return node.inverse.body;
            }

            return [];
          },
        },

        MustacheStatement: {
          exit(node: AST.MustacheStatement) {
            const parsed = parseInvocation(
              node.path,
              node.params,
              featureFlags,
              legacyHelpers,
              isStrictMode,
            );
            if (!parsed) return;

            const rawValue = Boolean(featureFlags[parsed.flagName]);
            const keepConsequent = parsed.isUnless ? !rawValue : rawValue;

            const consequent = node.params[parsed.valueParamOffset];
            const alternate = node.params[parsed.valueParamOffset + 1];
            const selected = keepConsequent ? consequent : alternate;

            if (!selected) {
              return null;
            }

            if (selected.type === 'SubExpression') {
              return b.mustache(
                selected.path,
                selected.params,
                selected.hash,
                !node.escaped,
                node.loc,
              );
            }

            return b.mustache(
              selected,
              undefined,
              undefined,
              !node.escaped,
              node.loc,
            );
          },
        },

        SubExpression: {
          exit(node: AST.SubExpression) {
            const parsed = parseInvocation(
              node.path,
              node.params,
              featureFlags,
              legacyHelpers,
              isStrictMode,
            );
            if (!parsed) return;

            const rawValue = Boolean(featureFlags[parsed.flagName]);
            const keepConsequent = parsed.isUnless ? !rawValue : rawValue;

            const consequent = node.params[parsed.valueParamOffset];
            const alternate = node.params[parsed.valueParamOffset + 1];
            const selected = keepConsequent ? consequent : alternate;

            return selected ?? b.undefined();
          },
        },
      },
    };
  };
}
