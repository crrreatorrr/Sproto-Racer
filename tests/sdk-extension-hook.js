import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/**
 * The vendored hub SDK is TypeScript compiled for Vite, so its imports omit `.js`.
 * Node's test runner needs the extension. The game's own files already include it. A name can have
 * a dot of its own (`./registry.gen` in 0.17.0), so what decides is which file is there.
 */
export async function resolve(specifier, context, nextResolve) {
  if ((specifier.startsWith('./') || specifier.startsWith('../')) && !/\.m?js$/i.test(specifier)) {
    const parent = context.parentURL ? dirname(fileURLToPath(context.parentURL)) : process.cwd();
    const file = join(parent, `${specifier}.js`);
    if (existsSync(file)) return { url: pathToFileURL(file).href, shortCircuit: true };
  }
  return nextResolve(specifier, context);
}
