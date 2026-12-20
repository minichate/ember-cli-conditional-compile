import type { PluginObj, NodePath } from '@babel/core';
import type * as BabelTypes from '@babel/types';
import { resolveConfig } from './config.js';
import { createTemplateTransform } from './template-transform.js';
import type {
  ConditionalCompileOptions,
  ResolvedConditionalCompileConfig,
} from './types.js';

interface BabelApi {
  types: typeof BabelTypes;
}

function getStaticBoolean(
  node: BabelTypes.Node | null | undefined,
  t: typeof BabelTypes,
): boolean | null {
  if (!node) return null;
  if (t.isBooleanLiteral(node)) {
    return node.value;
  }
  if (t.isUnaryExpression(node, { operator: '!' })) {
    const inner = getStaticBoolean(node.argument, t);
    return inner === null ? null : !inner;
  }
  return null;
}

function pruneDeadBranches(
  rootPath: NodePath<BabelTypes.Program>,
  t: typeof BabelTypes,
): void {
  rootPath.traverse({
    UnaryExpression: {
      exit(path) {
        if (path.node.operator === '!' && t.isBooleanLiteral(path.node.argument)) {
          path.replaceWith(t.booleanLiteral(!path.node.argument.value));
        }
      },
    },
    LogicalExpression: {
      exit(path) {
        const leftBool = getStaticBoolean(path.node.left, t);
        if (leftBool === null) return;

        if (path.node.operator === '&&') {
          path.replaceWith(leftBool ? path.node.right : t.booleanLiteral(false));
        } else if (path.node.operator === '||') {
          path.replaceWith(leftBool ? t.booleanLiteral(true) : path.node.right);
        }
      },
    },
    ConditionalExpression: {
      exit(path) {
        const testBool = getStaticBoolean(path.node.test, t);
        if (testBool === null) return;
        path.replaceWith(testBool ? path.node.consequent : path.node.alternate);
      },
    },
    IfStatement: {
      exit(path) {
        const testBool = getStaticBoolean(path.node.test, t);
        if (testBool === null) return;

        const kept = testBool ? path.node.consequent : path.node.alternate;
        if (!kept) {
          path.remove();
          return;
        }

        if (t.isBlockStatement(kept)) {
          // Only unwrap block when it contains no lexical declarations that could collide
          const hasLexical = kept.body.some(
            (stmt) =>
              (t.isVariableDeclaration(stmt) && stmt.kind !== 'var') ||
              t.isFunctionDeclaration(stmt) ||
              t.isClassDeclaration(stmt),
          );
          if (hasLexical) {
            path.replaceWith(kept);
          } else {
            path.replaceWithMultiple(kept.body);
          }
        } else {
          path.replaceWith(kept);
        }
      },
    },
  });
}

export function createBabelPlugin(
  options: ConditionalCompileOptions = {},
): (babel: BabelApi) => PluginObj {
  const config = resolveConfig(options);
  const { featureFlags, moduleSpecifiers } = config;
  const specifierSet = new Set(moduleSpecifiers);

  return function conditionalCompileBabelPlugin({ types: t }: BabelApi): PluginObj {
    return {
      name: 'ember-cli-conditional-compile',
      visitor: {
        Program(programPath) {
          let didReplace = false;

          programPath.traverse({
            ImportDeclaration(importPath) {
              const source = importPath.node.source.value;
              if (!specifierSet.has(source)) {
                return;
              }

              let allSpecifiersHandled = true;

              for (const specifier of importPath.get('specifiers')) {
                if (specifier.isImportSpecifier()) {
                  const imported = specifier.node.imported;
                  const importedName = t.isIdentifier(imported)
                    ? imported.name
                    : imported.value;

                  if (!(importedName in featureFlags)) {
                    throw specifier.buildCodeFrameError(
                      `[ember-cli-conditional-compile] Unknown feature flag "${importedName}" imported from "${source}".`,
                    );
                  }

                  const flagValue = Boolean(featureFlags[importedName]);
                  const localName = specifier.node.local.name;
                  const binding = importPath.scope.getBinding(localName);

                  if (binding) {
                    if (binding.constantViolations.length > 0) {
                      const violation = binding.constantViolations[0]!;
                      throw violation.buildCodeFrameError(
                        `[ember-cli-conditional-compile] Feature flag "${importedName}" is compile-time constant and cannot be reassigned.`,
                      );
                    }

                    for (const refPath of binding.referencePaths) {
                      refPath.replaceWith(t.booleanLiteral(flagValue));
                      didReplace = true;
                    }
                  }
                } else if (specifier.isImportNamespaceSpecifier()) {
                  const localName = specifier.node.local.name;
                  const binding = importPath.scope.getBinding(localName);

                  if (binding) {
                    for (const refPath of binding.referencePaths) {
                      const parent = refPath.parentPath;
                      if (
                        parent?.isMemberExpression() &&
                        parent.node.object === refPath.node &&
                        !parent.node.computed &&
                        t.isIdentifier(parent.node.property)
                      ) {
                        const flagName = parent.node.property.name;
                        if (!(flagName in featureFlags)) {
                          throw parent.buildCodeFrameError(
                            `[ember-cli-conditional-compile] Unknown feature flag "${flagName}" accessed on namespace import from "${source}".`,
                          );
                        }
                        parent.replaceWith(
                          t.booleanLiteral(Boolean(featureFlags[flagName])),
                        );
                        didReplace = true;
                      } else {
                        allSpecifiersHandled = false;
                      }
                    }
                  }
                } else {
                  throw specifier.buildCodeFrameError(
                    `[ember-cli-conditional-compile] Default imports from "${source}" are not supported. Use named imports: import { MY_FLAG } from '${source}'.`,
                  );
                }
              }

              if (allSpecifiersHandled) {
                importPath.remove();
              }
            },
          });

          if (didReplace) {
            pruneDeadBranches(programPath, t);
          }
        },
      },
    };
  };
}

export interface BuiltConditionalCompile {
  config: ResolvedConditionalCompileConfig;
  babelPlugin: (babel: BabelApi) => PluginObj;
  templateTransform: ReturnType<typeof createTemplateTransform>;
}

/**
 * Convenience helper for `babel.config.mjs` (mirrors `@embroider/macros`'s `buildMacros`).
 */
export function buildConditionalCompile(
  options: ConditionalCompileOptions = {},
): BuiltConditionalCompile {
  const config = resolveConfig(options);
  return {
    config,
    babelPlugin: createBabelPlugin(options),
    templateTransform: createTemplateTransform(options),
  };
}

export { createTemplateTransform } from './template-transform.js';
export { resolveConfig } from './config.js';
export type * from './types.js';
