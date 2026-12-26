import type { AnyFunction } from '@core/types/primitives.js';
import { expectMethodDecorator } from '@core/asserts/index.js';
import { metaSetArgs } from '@core/register/meta.js';
import type { ArgSource } from './router/args.js';

/**
 * Unwrap sugar for `@Args({ body: source })`.
 * The handler receives `(value, request, reply)` — the body value directly, not wrapped in an object.
 *
 * - `@Body()` or `@Body(true)`: raw `request.body`
 * - `@Body(DtoClass)`: convert + validate via `plainToInstance`
 * - `@Body((req, reply) => value)`: custom extractor
 */
export function Body(source?: ArgSource) {
  return function (target: AnyFunction, context: ClassMethodDecoratorContext) {
    expectMethodDecorator(target, context);
    metaSetArgs(context, { spec: { body: source ?? true }, unwrap: 'body' });
  };
}

/**
 * Unwrap sugar for `@Args({ params: source })`.
 * The handler receives `(value, request, reply)` — the params value directly.
 */
export function Params(source?: ArgSource) {
  return function (target: AnyFunction, context: ClassMethodDecoratorContext) {
    expectMethodDecorator(target, context);
    metaSetArgs(context, { spec: { params: source ?? true }, unwrap: 'params' });
  };
}

/**
 * Unwrap sugar for `@Args({ query: source })`.
 * The handler receives `(value, request, reply)` — the query value directly.
 */
export function Query(source?: ArgSource) {
  return function (target: AnyFunction, context: ClassMethodDecoratorContext) {
    expectMethodDecorator(target, context);
    metaSetArgs(context, { spec: { query: source ?? true }, unwrap: 'query' });
  };
}
