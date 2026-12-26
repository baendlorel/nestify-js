import type { FastifyRequest, FastifyReply } from 'fastify';
import { _entries } from '@nestify-js/shared';
import { plainToInstance, ValidationError } from '@nestify-js/validator';
import { BadRequestException } from '@core/exceptions/index.js';
import { isClass, isThenable } from '@core/asserts/index.js';
import type { ArgsMeta } from '@core/types/index.js';
import type { ArgSource, ReservedArgKey } from '@core/decorators/router/args.js';

type Resolver = (req: FastifyRequest, reply: FastifyReply) => unknown;
export type ArgsResolver = (req: FastifyRequest, reply: FastifyReply) => Promise<unknown>;

/** The spec is already validated by the decorator, so classes and `true` only appear on reserved keys. */
function compileSource(key: string, source: ArgSource): Resolver {
  const part = key as ReservedArgKey;
  if (source === true) {
    return (req) => req[part];
  }
  if (!isClass(source)) {
    return source; // custom extractor (sync or async)
  }

  return (req) => {
    try {
      return plainToInstance(source, req[part]);
    } catch (e) {
      if (e instanceof ValidationError) {
        throw new BadRequestException(`${key}: ${e.message}`);
      }
      throw e;
    }
  };
}

/**
 * Compile an `@Args` spec into one function producing the handler's first argument.
 * Called once at route registration; the returned function is reused for every request.
 */
export function compileArgs({ spec, unwrap }: ArgsMeta): ArgsResolver {
  const entries = _entries(spec).map(([key, source]) => [key, compileSource(key, source)] as const);

  return async (req, reply) => {
    const result: Record<string, unknown> = {};
    for (const [key, resolve] of entries) {
      const value = resolve(req, reply);
      result[key] = isThenable(value) ? await value : value;
    }
    return unwrap ? result[unwrap] : result;
  };
}
