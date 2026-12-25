/**
 * Thrown when a value fails a validation decorator.
 * - `field` is the name of the decorated field
 * - `message` already contains the field name unless a custom message was supplied via `@Validate`
 */
export class ValidationError extends Error {
  constructor(
    public readonly field: string,
    message: string,
  ) {
    super(message);
    this.name = 'ValidationError';
  }
}
