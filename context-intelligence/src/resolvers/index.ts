/**
 * One resolver function serves both surfaces (manifest: `function.resolver`).
 * Task 1 health, Task 2 context and the Task 2.6 impact report share it.
 */

import Resolver from "@forge/resolver";
import { registerHealth } from "./health";
import { registerContext } from "./context";
import { registerImpact } from "./impact";

const resolver = new Resolver();
registerHealth(resolver);
registerContext(resolver);
registerImpact(resolver);

export const handler = resolver.getDefinitions();
