import { _isNil, _metaGetByClass, sym } from '@nestify-js/shared';
import { ValidationError } from './errors.js';
import type { Condition } from './metadata.js';

/**
 * Run the registered conditions of every field against the current values of `instance`.
 * @throws {ValidationError} on the first failing condition
 */
export function validate(instance: object): void {
  // Read the class from the prototype: input data may contain a `constructor` property.
  const cls = Object.getPrototypeOf(instance)?.constructor;
  const fields = _metaGetByClass<Record<PropertyKey, Condition[]>>(cls, [sym.validator]) ?? {};

  for (const key of Reflect.ownKeys(fields)) {
    const conditions = fields[key];
    const value = (instance as Record<PropertyKey, unknown>)[key];
    const skipped =
      (_isNil(value) && conditions.some((c) => c.optional)) || conditions.some((c) => c.when && !c.when(value));
    if (skipped) {
      continue;
    }

    const name = String(key);
    for (const { check } of conditions) {
      const message = check?.(value, name);
      if (message !== undefined) {
        throw new ValidationError(name, message);
      }
    }
  }
}
