/**
 * Thrown when a value fails a validation decorator.
 * - `field` is the name of the decorated field
 * - `message` already contains the field name unless a custom `message` option was supplied
 * - `context` is the `context` option of the failing decorator
 */
export class ValidationError extends Error {
  constructor(
    public readonly field: string,
    message: string,
    public readonly context?: unknown,
  ) {
    super(message);
    this.name = 'ValidationError';
  }
}
