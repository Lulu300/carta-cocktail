import { writeFileSync } from 'node:fs';

// The built-in JSON reporter drops errors from nested suites and flattens
// assertion and hook errors to stack strings. Keep their origin and type.
export function summarize(modules, unhandled, reason) {
  const suites = modules.flatMap((mod) => [mod, ...mod.children.allSuites()]);
  const cases = modules.flatMap((mod) =>
    Array.from(mod.children.allTests(), (test) => {
      const result = test.result();
      return {
        name: test.fullName,
        state: result.state,
        errors: result.errors?.map((error) => error.name) ?? [],
      };
    }),
  );
  return {
    reason,
    runnerError: unhandled.length > 0 || suites.some((suite) => suite.errors().length > 0),
    cases,
  };
}

export default class MutationReporter {
  onInit(context) {
    this.output = context.config.outputFile;
  }

  onTestRunEnd(modules, unhandled, reason) {
    writeFileSync(this.output, JSON.stringify(summarize(modules, unhandled, reason)));
  }
}
