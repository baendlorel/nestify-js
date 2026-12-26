import { argsDecorator, type ArgSource, type ReservedArgKey } from './router/args.js';

const unwrapArg =
  (key: ReservedArgKey) =>
  (source: ArgSource = true) =>
    argsDecorator({ [key]: source }, key);

/**
 * Unwrap sugar for `@Args({ body: source })`.
 * The handler receives `(value, request, reply)` — the body value directly, not wrapped in an object.
 * With `@File` / `@Files` it receives `(value, file, request, reply)`.
 *
 * - `@Body()` or `@Body(true)`: raw `request.body`
 * - `@Body(DtoClass)`: convert + validate via `plainToInstance`
 * - `@Body((req, reply) => value)`: custom extractor
 */
export const Body = unwrapArg('body');

/**
 * Unwrap sugar for `@Args({ params: source })`.
 * The handler receives `(value, request, reply)` — the params value directly.
 */
export const Params = unwrapArg('params');

/**
 * Unwrap sugar for `@Args({ query: source })`.
 * The handler receives `(value, request, reply)` — the query value directly.
 */
export const Query = unwrapArg('query');
