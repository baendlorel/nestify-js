import type { AnyFunction, Constructor } from '@core/types/primitives.js';
import type { FilterTask, GuardTask, InterceptorTask, PipeTask } from '@core/types/middleware.js';
import type { ReservedArgKey } from '@core/decorators/router/args.js';
import type { FastifyReply, FastifyRequest } from 'fastify';

import { TaskifyAsync } from 'serial-task';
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
  unwrap?: ReservedArgKey,
) {
  const { guard, interceptor, pipe, filter } = middlewares;
  return async function (request: FastifyRequest, reply: FastifyReply) {
    const context = new ExecutionContext([request, reply], 'http', controller, method);
    let interceptorHandlers: NestifyInterceptorNextHandler[] = [];

    try {
      // Guards
      await guard(context);

      // Interceptors
      const interceptResult = await interceptor(context, new NestifyInterceptorNextHandler());
      interceptorHandlers = (interceptResult.results as NestifyInterceptorNextHandler[]) ?? [];

      // Pipes operate on the route's args object, starting from a fresh `{}` per request.
      const initialArgs: Record<string, unknown> = {};
      const piped = await pipe(context, initialArgs);
      const args = piped.trivial ? initialArgs : piped.value;
      const first = unwrap ? args?.[unwrap] : args;

      // Controller method + interceptor leave
      const result = await method(first, request, reply);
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
