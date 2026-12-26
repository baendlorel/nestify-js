import type { AnyFunction, Constructor } from '@core/types/primitives.js';
import type { FilterTask, GuardTask, InterceptorTask, PipeTask } from '@core/types/middleware.js';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { ArgsResolver } from './args.js';

import { TaskifyAsync } from 'serial-task';
import { expectArray } from '@core/asserts/index.js';
import { ExecutionContext } from '@core/common/execution-context.js';
import { NestifyInterceptorNextHandler } from '@core/decorators/middlewares/interceptor.js';
import { runReverseInterceptors } from './middlewares/interceptor.js';

interface MiddlewareGroup {
  guard: TaskifyAsync<GuardTask>;
  interceptor: TaskifyAsync<InterceptorTask>;
  pipe: TaskifyAsync<PipeTask>;
  filter: TaskifyAsync<FilterTask>;
}

export function createHandler(
  controller: Constructor,
  method: AnyFunction,
  middlewares: MiddlewareGroup,
  resolveArgs?: ArgsResolver,
  hasUpload = false,
) {
  const { guard, interceptor, pipe, filter } = middlewares;
  // With @Args, pipe output is ignored unless the route declares an upload.
  const usePipeOutput = !resolveArgs || hasUpload;
  return async function (request: FastifyRequest, reply: FastifyReply) {
    const context = new ExecutionContext([request, reply], 'http', controller, method);
    let interceptorHandlers: NestifyInterceptorNextHandler[] = [];

    try {
      // Guards
      await guard(context);

      // Interceptors
      const interceptResult = await interceptor(context, new NestifyInterceptorNextHandler());
      interceptorHandlers = (interceptResult.results as NestifyInterceptorNextHandler[]) ?? [];

      // Pipes (custom pipes still run for side effects / request mutation)
      const piped = await pipe(context, [], {});
      let pipeArgs: any[] | undefined;
      if (!piped.trivial && usePipeOutput) {
        expectArray(piped.value, `Pipe must return an array, but got: ${String(piped)}`);
        pipeArgs = piped.value;
      }

      let callArgs: any[];
      if (resolveArgs) {
        const args = await resolveArgs(request, reply);
        callArgs = pipeArgs ? [args, ...pipeArgs, request, reply] : [args, request, reply];
      } else {
        callArgs = pipeArgs ?? [request, reply];
      }

      // Controller method + interceptor leave
      const result = await method(...callArgs);
      const outcome = await runReverseInterceptors(interceptorHandlers, { ok: true, value: result });
      if (outcome.ok) {
        return outcome.value;
      }

      await filter(context, outcome.error);
    } catch (e) {
      const outcome = await runReverseInterceptors(interceptorHandlers, { ok: false, error: e });
      if (outcome.ok) {
        return outcome.value;
      }

      await filter(context, outcome.error);
    }
  };
}
