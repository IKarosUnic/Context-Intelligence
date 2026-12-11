/**
 * Test support: a stand-in for `@forge/bridge` so Node can import the Custom
 * UI parser module without the Forge tunnel connection check that runs at
 * import time. Only parseIssueContext is exercised; invoke/view are never
 * called by the parser tests.
 */

export const invoke = async (): Promise<unknown> => {
  throw new Error("bridge invoke is not available in tests");
};

export const view = {
  getContext: async (): Promise<unknown> => {
    throw new Error("bridge view is not available in tests");
  },
};
