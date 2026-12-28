import type { FastifyRequest, FastifyReply } from 'fastify';
import { _entries } from '@nestify-js/shared';
import type { NestifyInstance } from '@core/types/instance.js';
import { BadRequestException, HttpException } from '@core/exceptions/index.js';
import { isClass, isThenable } from '@core/asserts/index.js';
import type { ExecutionContext } from '@core/common/execution-context.js';
import type { PipeTask } from '@core/types/middleware.js';
import type { ArgsMeta } from '@core/types/index.js';
import type { ArgSource, ReservedArgKey } from '@core/decorators/router/args.js';

type Resolver = (req: FastifyRequest, reply: FastifyReply) => unknown;

function compileSource(app: NestifyInstance, key: string, source: ArgSource): Resolver {
  const part = key as ReservedArgKey;
  if (source === true) {
    return (req) => req[part];
  }
  if (!isClass(source)) {
    return source; // custom extractor (sync or async)
  }

  const validate = app.nestifyValidationCompiler(source);
  return (req) => validate(req[part]);
}

/**
 * Build the built-in arguments pipe for `@Args` / `@Body` / `@Params` / `@Query`.
 */
export function createArgsPipe(app: NestifyInstance, { spec }: ArgsMeta): PipeTask {
  const entries = _entries(spec).map(([key, source]) => [key, compileSource(app, key, source)] as const);

  return async (context: ExecutionContext, input: any = {}) => {
    const http = context.switchToHttp();
    const request = http.getRequest();
    const reply = http.getReply();
    const args = input && typeof input === 'object' ? { ...input } : {};

    for (const [key, resolve] of entries) {
      try {
        const value = resolve(request, reply);
        args[key] = isThenable(value) ? await value : value;
      } catch (e) {
        if (e instanceof HttpException) {
          throw e;
        }
        const message = e instanceof Error ? e.message : String(e);
        throw new BadRequestException(`${key}: ${message}`);
      }
    }

    return args;
  };
}
