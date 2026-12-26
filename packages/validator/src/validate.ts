import { _isNil } from '@nestify-js/shared';
import { ValidationError } from './errors.js';
import { fieldMetas } from './metadata.js';

/**
 * Run the registered checks of every field against the current values of `instance`.
 * @throws {ValidationError} on the first failing check
 */
export function validate(instance: object): void {
  // Read the class from the prototype: input data may contain a `constructor` property.
  const fields = fieldMetas(Object.getPrototypeOf(instance)?.constructor);

  for (const key of Reflect.ownKeys(fields)) {
    const { optional, when = [], checks = [] } = fields[key];
    const value = (instance as Record<PropertyKey, unknown>)[key];
    if ((optional && _isNil(value)) || !when.every((condition) => condition(value))) {
      continue;
    }

    const name = String(key);
    for (const check of checks) {
      const message = check(value, name);
      if (message !== undefined) {
        throw new ValidationError(name, message);
      }
    }
  }
}
