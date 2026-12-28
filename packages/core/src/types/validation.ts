/**
 * Turns a validator (for example a DTO class decorated by `@nestify-js/validator`)
 * into a per-value convert + validate function.
 *
 * - Called once per argument source at route registration time.
 * - The returned function is called for every request; it must throw when the
 *   value is invalid.
 * - The default implementation accepts `@nestify-js/validator` classes and uses
 *   `compileValidator`.
 */
export type NestifyValidationCompiler = (validator: unknown) => (value: unknown) => unknown;
