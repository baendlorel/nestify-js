import type { AnyFunction } from '@core/types/primitives.js';
import type { FastifyRequest, FastifyReply } from 'fastify';
import { _entries, _metaGetByClass, sym } from '@nestify-js/shared';
import { expectMethodDecorator, expectObject, expect, isClass } from '@core/asserts/index.js';
import { metaSetArgs } from '@core/register/meta.js';

/**
 * A source for one argument field:
 * - `true`: pass the raw request part through without validation (reserved keys only)
 * - A DTO class (constructor with validator decorators): convert + validate via `plainToInstance`
 * - A function `(req, reply) => value`: custom extractor (sync or async)
 */
export type ArgSource = true | (new (...args: any[]) => object) | ((req: FastifyRequest, reply: FastifyReply) => any);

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

const reservedKeyList = RESERVED_ARG_KEYS.join(', ');

/** Shared by `@Args` and its unwrap sugar, so both validate the spec the same way. */
export function argsDecorator(spec: ArgsSpec, unwrap?: ReservedArgKey) {
  return function (target: AnyFunction, context: ClassMethodDecoratorContext) {
    expectMethodDecorator(target, context);
    expectObject(spec, '@Args spec must be an object');

    for (const [key, source] of _entries(spec)) {
      const isDto = isClass(source);
      expect(
        source === true || typeof source === 'function',
        `@Args: source for '${key}' must be true, a DTO class, or a function (req, reply) => value`,
      );
      if (source === true || isDto) {
        expect(
          (RESERVED_ARG_KEYS as readonly string[]).includes(key),
          `@Args: 'true' and DTO class sources are only allowed for reserved keys (${reservedKeyList}), got '${key}'`,
        );
      }
      if (isDto) {
        expect(
          _metaGetByClass(source, [sym.validator]) !== undefined,
          `@Args: DTO class '${source.name}' for '${key}' has no validator decorators`,
        );
      }
    }

    metaSetArgs(context, { spec, unwrap });
  };
}

/**
 * Unified request-argument decorator.
 *
 * The handler receives `(argsObj, request, reply)` where `argsObj` contains
 * one key per entry in the spec. Reserved keys (`body`, `params`, `query`)
 * read from the corresponding request part when source is `true` or a DTO class.
 * Other keys must use a function extractor.
 *
 * With `@File` / `@Files` the handler receives `(argsObj, file, request, reply)`.
 *
 * Multiple `@Args` on the same method: the last applied (topmost in source) wins.
 *
 * @example
 * ```ts
 * const createArgs = { params: IdDto, body: CreateDto, query: true } satisfies ArgsSpec;
 *
 * @Args(createArgs)
 * create({ params, body, query }: ArgsOf<typeof createArgs>, req: FastifyRequest, reply: FastifyReply) {}
 * ```
 */
export function Args(spec: ArgsSpec) {
  return argsDecorator(spec);
}
