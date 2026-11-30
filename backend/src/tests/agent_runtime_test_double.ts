/**
 * A runtime test double for `AgentConfigController` (#2749): its session start asks for a first
 * batch, which these doubles serve from their own `run`, with nothing for a model to refine.
 */
export function withFirstBatch<T extends { run: (...args: any[]) => Promise<unknown> }>(runtime: T) {
  return Object.assign(runtime, {
    runFirstBatch: jest.fn(async (input: unknown) => ({ result: await runtime.run(input), refines: false })),
  });
}
