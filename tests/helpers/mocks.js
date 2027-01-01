import assert from "node:assert/strict";
import { beforeEach, mock } from "node:test";

export function stubMethods(defaults) {
  const methods = {};
  for (const [name, implementation] of Object.entries(defaults)) {
    methods[name] = mock.fn(implementation);
  }

  beforeEach(() => {
    for (const [name, implementation] of Object.entries(defaults)) {
      methods[name].mock.resetCalls();
      methods[name].mock.mockImplementation(implementation);
    }
  });

  return methods;
}

export function mockRepository(url, methods, namedExports = {}, properties = {}) {
  mock.module(url, {
    namedExports,
    defaultExport: class {
      constructor() {
        Object.assign(this, methods, properties);
      }
    },
  });
}

export function assertCalls(fn, ...calls) {
  assert.deepEqual(fn.mock.calls.map(({ arguments: args }) => args), calls);
}
