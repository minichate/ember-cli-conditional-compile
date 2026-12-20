export { conditionalCompile } from './vite.js';
export {
  buildConditionalCompile,
  createBabelPlugin,
  createTemplateTransform,
} from './babel.js';
export { resolveConfig, DEFAULT_MODULE_SPECIFIERS } from './config.js';
export { generateDtsContent, writeDtsFile } from './dts.js';
export type * from './types.js';
