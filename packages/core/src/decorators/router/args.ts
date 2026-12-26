import type { AnyFunction } from '@core/types/primitives.js';
import type { FastifyRequest, FastifyReply } from 'fastify';
import { expectMethodDecorator, expectObject, expect } from '@core/asserts/index.js';
import { metaSetArgs } from '@core/register/meta.js';

/**
 * A source for one argument field:
 * - `true`: pass the raw request part through without validation (reserved keys only)
 * - A DTO class (constructor with validator decorators): convert + validate via `plainToInstance`
 * - A function `(req, reply) => value`: custom extractor (sync or async)
 */
export type ArgSource =
  | true
  | (new (...args: any[]) => object)
  | ((req: FastifyRequest, reply: FastifyReply) => any);

export type ArgsSpec = Record<string, ArgSource>;

/**
 * Infer the handler's first-argument type from an `@Args` spec.
 *
 * - DTO constructor → instance type
 * - `true` → `unknown`
 * - extractor function → `Awaited<ReturnType>`
 * - instance type passed directly → identity
 */
export type ArgsOf<T> = {
  [K in keyof T]: T[K] extends true
    ? unknown
    : T[K] extends abstract new (...args: any[]) => infer I
      ? I
      : T[K] extends (...args: any[]) => infer R
        ? Awaited<R>
        : T[K];
};

/** Reserved keys that map to Fastify request parts when source is `true` or a DTO class. */
export const RESERVED_ARG_KEYS = ['body', 'params', 'query'] as const;
export type ReservedArgKey = (typeof RESERVED_ARG_KEYS)[number];

/**
 * Unified request-argument decorator.
 *
 * The handler receives `(argsObj, request, reply)` where `argsObj` contains
 * one key per entry in the spec. Reserved keys (`body`, `params`, `query`)
 * read from the corresponding request part when source is `true` or a DTO class.
 * Other keys must use a function extractor.
 *
 * Multiple `@Args` on the same method: the last applied (topmost in source) wins.
 *
 * @example
 * ```ts
 * @Args({ params: IdDto, body: CreateDto, query: true, token: (req) => req.headers['x-token'] })
 * create({ params, body, query, token }: ArgsOf<{ params: typeof IdDto; body: typeof CreateDto; query: true; token: (req: any) => string }>, req, reply) {}
 * ```
 */
export function Args(spec: ArgsSpec) {
  return function (target: AnyFunction, context: ClassMethodDecoratorContext) {
    expectMethodDecorator(target, context);
    expectObject(spec, '@Args spec must be an object');

    for (const [key, source] of Object.entries(spec)) {
      if (source === true) {
        expect(
          (RESERVED_ARG_KEYS as readonly string[]).includes(key),
          `@Args: 'true' source is only allowed for reserved keys (${RESERVED_ARG_KEYS.join(', ')}), got '${key}'`,
        );
      } else if (typeof source !== 'function') {
        throw new Error(`@Args: source for '${key}' must be true, a DTO class, or a function (req, reply) => value`);
      }
    }

    metaSetArgs(context, { spec });
  };
}
