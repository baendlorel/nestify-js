import type { FastifyRequest, FastifyReply } from 'fastify';
import { _metaGetByClass, sym } from '@nestify-js/shared';
import { plainToInstance, ValidationError } from '@nestify-js/validator';
import { BadRequestException } from '@core/exceptions/index.js';
import { isThenable } from '@core/asserts/index.js';
import type { ArgsMeta } from '@core/types/index.js';
import { RESERVED_ARG_KEYS } from '@core/decorators/router/args.js';

/** Map reserved @Args keys to Fastify request properties. */
const REQUEST_PART: Record<string, string> = {
  body: 'body',
  params: 'params',
  query: 'query',
};

interface ArgsEntry {
  key: string;
  resolve: (req: FastifyRequest, reply: FastifyReply) => any;
}

export interface ArgsPlan {
  /** When set, the handler receives the single unwrapped value instead of the args object. */
  unwrap?: string;
  entries: ArgsEntry[];
}

/**
 * Compile an `@Args` spec into a plan of resolver closures.
 * Called once at route registration; the returned plan is reused for every request.
 */
export function compileArgsPlan(meta: ArgsMeta): ArgsPlan {
  const entries: ArgsEntry[] = [];

  for (const [key, source] of Object.entries(meta.spec)) {
    if (source === true) {
      const part = REQUEST_PART[key];
      entries.push({ key, resolve: (req) => (req as any)[part] });
      continue;
    }

    if (typeof source === 'function') {
      // Distinguish DTO class (has validator metadata) from extractor function.
      const isDto = _metaGetByClass(source as any, [sym.validator]) !== undefined;

      if (isDto) {
        const part = REQUEST_PART[key];
        if (!part) {
          throw new Error(
            `@Args: DTO class source is only allowed for reserved keys (${RESERVED_ARG_KEYS.join(', ')}), got '${key}'`,
          );
        }
        const Dto = source as new (...args: any[]) => object;
        entries.push({
          key,
          resolve: (req) => {
            try {
              return plainToInstance(Dto, (req as any)[part]);
            } catch (e) {
              if (e instanceof ValidationError) {
                throw new BadRequestException(`${key}: ${e.message}`);
              }
              throw e;
            }
          },
        });
      } else {
        // Custom extractor function (sync or async).
        entries.push({ key, resolve: source as (req: FastifyRequest, reply: FastifyReply) => any });
      }
      continue;
    }

    throw new Error(`@Args: invalid source for '${key}'`);
  }

  return { unwrap: meta.unwrap, entries };
}

/**
 * Resolve all argument entries against the current request.
 * Awaits async extractors; sync values pass through without extra microtasks.
 */
export async function resolveArgs(
  plan: ArgsPlan,
  req: FastifyRequest,
  reply: FastifyReply,
): Promise<Record<string, any>> {
  const result: Record<string, any> = {};
  for (const entry of plan.entries) {
    const value = entry.resolve(req, reply);
    result[entry.key] = isThenable(value) ? await value : value;
  }
  return result;
}
