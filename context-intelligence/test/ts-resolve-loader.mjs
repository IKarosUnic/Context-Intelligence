import { existsSync } from "node:fs";
import { register } from "node:module";
import { fileURLToPath } from "node:url";

register(import.meta.url);

// Node type stripping needs a file extension. Resolve extensionless relative
// imports to a .ts file, as tsc does in CommonJS mode. Test-only.
export async function resolve(specifier, context, next) {
  const relative = specifier.startsWith("./") || specifier.startsWith("../");
  const hasExtension = /\.[cm]?[jt]sx?$/.test(specifier);
  if (relative && !hasExtension && context.parentURL !== undefined) {
    const candidate = new URL(specifier + ".ts", context.parentURL);
    if (existsSync(fileURLToPath(candidate))) {
      return next(candidate.href, context);
    }
  }
  return next(specifier, context);
}
