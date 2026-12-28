import { createSerialTaskAsync, TaskifyAsync } from 'serial-task';
import type { PipeOptions, PipeTask, PipeFullSchema, NestifyPipeLike } from '@core/types/middleware.js';
import type { NestifyInstance } from '@core/types/instance.js';
import { InjectToken } from '@core/types/injection.js';

/**
 * Create the route's pipe pipeline.
 * - `leadingTasks` run before the pipes registered via `@UsePipes` (used by the
 *   built-in argument pipeline: `@Args` / `@Body` / `@Params` / `@Query`)
 * - every task has the signature `(context, args, schema?) => args`
 */
export function createPipe(
  app: NestifyInstance,
  pipeOpts: PipeOptions[],
  leadingTasks: PipeTask[] = [],
): TaskifyAsync<PipeTask> {
  const tokens: InjectToken[] = [];
  const schemas: (PipeFullSchema | undefined)[] = leadingTasks.map(() => undefined);

  for (let i = 0; i < pipeOpts.length; i++) {
    const { pipe, schema } = pipeOpts[i];
    tokens.push(pipe as InjectToken);
    schemas.push(schema);
  }

  return createSerialTaskAsync<PipeTask>({
    tasks: [...leadingTasks, ...app.injector.getMiddlewareHooks<NestifyPipeLike>(tokens, 'transform')],
    // * the [cx, input] are the initial args of the pipeline: `pipe(context, initialArgs)`.
    // So it would be [context, input, schema?]
    // & the first task receives the initial args object, later tasks receive the previous return value.
    resultWrapper: (_task, i, _tasks, [cx, input], lastReturn) => [cx, i === 0 ? input : lastReturn, schemas[i]],
    breakCondition: () => false,
    skipCondition: () => false,
  });
}
