import { _isArray, _isNil } from '@nestify-js/shared';
import { ValidationError } from './errors.js';
import { fieldMetas, type ValidationArguments, type ValidationOptions } from './metadata.js';

/** The values checked by `each: true`. */
function itemsOf(value: unknown): Iterable<unknown> {
  if (value instanceof Set || value instanceof Map) {
    return value.values();
  }
  return _isArray(value) ? value : [value];
}

function constraintToString(constraint: unknown): string {
  if (_isArray(constraint)) {
    return constraint.join(', ');
  }
  return String(typeof constraint === 'symbol' ? constraint.description : constraint);
}

/** Same placeholders as `class-validator`. */
function formatMessage(message: NonNullable<ValidationOptions['message']>, args: ValidationArguments): string {
  const { value, property, targetName, constraints } = args;
  const tokens = constraints.map((c, i): [string, string] => [`$constraint${i + 1}`, constraintToString(c)]);
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    tokens.push(['$value', String(value)]);
  }
  tokens.push(['$property', property], ['$target', targetName]);

  let text = typeof message === 'function' ? message(args) : message;
  for (const [token, replacement] of tokens) {
    // A replacer function keeps `$&` and the like in the replacement literal.
    text = text.replaceAll(token, () => replacement);
  }
  return text;
}

/**
 * Run the registered checks of every field against the current values of `instance`.
 * @throws {ValidationError} on the first failing check
 */
export function validate(instance: object): void {
  // Read the class from the prototype: input data may contain a `constructor` property.
  const cls = Object.getPrototypeOf(instance)?.constructor;
  const fields = fieldMetas(cls);

  for (const key of Reflect.ownKeys(fields)) {
    const { optional, when = [], checks = [] } = fields[key];
    const value = (instance as Record<PropertyKey, unknown>)[key];
    if ((optional && _isNil(value)) || !when.every((condition) => condition(value))) {
      continue;
    }

    const property = String(key);
    for (const { check, options = {}, constraints = [], allowNil } of checks) {
      if (allowNil && _isNil(value)) {
        continue;
      }
      const { each, message, context } = options;
      const name = each ? `each value in ${property}` : property;
      for (const item of each ? itemsOf(value) : [value]) {
        const failure = check(item, name);
        if (failure === undefined) {
          continue;
        }
        const args = { value, property, targetName: cls.name, object: instance, constraints };
        throw new ValidationError(property, message === undefined ? failure : formatMessage(message, args), context);
      }
    }
  }
}
