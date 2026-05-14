/**
 * Shared test utilities for the API server test suite.
 *
 * makeQueryChain(resolveWith) creates a chainable thenable that simulates the
 * fluent Drizzle ORM builder. It can be awaited directly (resolves to
 * resolveWith) and also supports .from(), .where(), .orderBy(), .values(), and
 * .returning() so it can stand in for both db.select() and tx.insert() chains.
 */
export const makeQueryChain = (resolveWith: unknown) => {
  const promise = Promise.resolve(resolveWith);
  const chain: Record<string, unknown> = {};
  chain["then"] = (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) =>
    promise.then(res, rej);
  chain["catch"] = (rej: (e: unknown) => unknown) => promise.catch(rej);
  chain["finally"] = (fn: () => void) => promise.finally(fn);
  chain["from"] = () => chain;
  chain["where"] = () => chain;
  chain["orderBy"] = () => chain;
  chain["values"] = () => chain;
  chain["returning"] = () => promise;
  return chain;
};
