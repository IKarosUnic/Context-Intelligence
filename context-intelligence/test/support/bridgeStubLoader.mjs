// Test-only module-resolution hook: redirects the bare `@forge/bridge`
// specifier to the local stub so the Custom UI parser module can be
// imported under Node. Registered from test/uiParser.test.ts.
import { register } from "node:module";
import { pathToFileURL } from "node:url";

register(import.meta.url, pathToFileURL("./bridgeStubLoader.mjs"));

const stubUrl = new URL("./forgeBridgeStub.ts", import.meta.url);

export async function resolve(specifier, context, next) {
  if (specifier === "@forge/bridge") {
    return { url: stubUrl.href, shortCircuit: true };
  }
  return next(specifier, context);
}
