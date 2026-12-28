import { _isRecord, _isNil, _isArray } from '@nestify-js/shared';
import { ValidationError } from './errors.js';
import { fieldList, fieldMeta, type ValidationOptions } from './metadata.js';
import { validate } from './validate.js';

/** A validator failing with `${field} ${message}`. */
function rule(
  test: (value: unknown) => boolean,
  message: string,
  options?: ValidationOptions,
  ...constraints: unknown[]
) {
  return fieldList('checks', {
    check: (value, name) => (test(value) ? undefined : `${name} ${message}`),
    options,
    constraints,
  });
}

const numberRule = (
  test: (value: number) => boolean,
  message: string,
  options?: ValidationOptions,
  ...constraints: unknown[]
) => rule((v) => typeof v === 'number' && test(v), message, options, ...constraints);

const stringRule = (
  test: (value: string) => boolean,
  message: string,
  options?: ValidationOptions,
  ...constraints: unknown[]
) => rule((v) => typeof v === 'string' && test(v), message, options, ...constraints);

const arrayRule = (
  test: (value: unknown[]) => boolean,
  message: string,
  options?: ValidationOptions,
  ...constraints: unknown[]
) => rule((v) => _isArray(v) && test(v), message, options, ...constraints);

const oneOf = (values: readonly unknown[]) => `must be one of the following values: ${values.map(String).join(', ')}`;

function expectNumberOption(value: number, decorator: string) {
  if (typeof value !== 'number' || Number.isNaN(value)) {
    throw new Error(`${decorator} decorator requires a number`);
  }
}

function expectSizeOption(value: number, decorator: string) {
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`${decorator} decorator requires a non-negative integer`);
  }
}

// ---------------------------------------------------------------------------
// General
// ---------------------------------------------------------------------------

/**
 * A custom validation decorator.
 * @param fn returning `false` fails validation, returning anything else passes.
 *   You may also throw your own error (it is wrapped in `ValidationError` unless it already is one).
 */
export function Validate(fn: (value: unknown) => any, options?: ValidationOptions) {
  if (typeof fn !== 'function') {
    throw new Error('Validate decorator requires a function');
  }

  return fieldList('checks', {
    check: (value, name) => {
      try {
        return fn(value) === false ? `${name} validation failed` : undefined;
      } catch (e) {
        if (e instanceof ValidationError) {
          throw e;
        }
        return e instanceof Error ? e.message : String(e);
      }
    },
    options,
  });
}

/**
 * Skip all other validation decorators on this field when the value is `null` or `undefined`.
 * Works regardless of decorator order.
 *
 * When a `defaultValue` function is provided and the value is nil during `compileValidator`,
 * the function is called with the raw plain object and its return value is assigned before validation.
 */
export function IsOptional(defaultValue?: (raw: any) => unknown) {
  if (defaultValue !== undefined && typeof defaultValue !== 'function') {
    throw new Error('IsOptional defaultValue must be a function (raw) => value');
  }
  return fieldMeta({ optional: true, defaultValue });
}

/**
 * Conditionally skip all other validation decorators on this field.
 * The condition is evaluated with the field value during validation.
 */
export function ValidateIf(condition: (value: unknown) => boolean) {
  if (typeof condition !== 'function') {
    throw new Error('ValidateIf decorator requires a function');
  }
  return fieldList('when', condition);
}

/** Checks that the value is not `null` or `undefined`. */
export function IsDefined(options?: ValidationOptions) {
  return rule((v) => !_isNil(v), 'should not be null or undefined', options);
}

const isEmptyValue = (value: unknown) => value === '' || _isNil(value);

/** Checks that the value is not empty (`''`, `null` or `undefined`). */
export function IsNotEmpty(options?: ValidationOptions) {
  return rule((v) => !isEmptyValue(v), 'should not be empty', options);
}

/** Checks that the value is empty (`''`, `null` or `undefined`). */
export function IsEmpty(options?: ValidationOptions) {
  return rule(isEmptyValue, 'must be empty', options);
}

/** Checks that the value is a boolean. */
export function IsBoolean(options?: ValidationOptions) {
  return rule((v) => typeof v === 'boolean', 'must be a boolean value', options);
}

// ---------------------------------------------------------------------------
// Number
// ---------------------------------------------------------------------------

/** Checks that the value is a number (finite). */
export function IsNumber(options?: ValidationOptions) {
  return rule(Number.isFinite, 'must be a number', options);
}

/** Checks that the value is an integer. */
export function IsInt(options?: ValidationOptions) {
  return rule(Number.isInteger, 'must be an integer number', options);
}

/** Checks that the value is greater than or equal to `n`. */
export function Min(n: number, options?: ValidationOptions) {
  expectNumberOption(n, 'Min');
  return numberRule((v) => v >= n, `must be a number greater than or equal to ${n}`, options, n);
}

/** Checks that the value is less than or equal to `n`. */
export function Max(n: number, options?: ValidationOptions) {
  expectNumberOption(n, 'Max');
  return numberRule((v) => v <= n, `must be a number less than or equal to ${n}`, options, n);
}

/** Checks that the value is a positive number (`> 0`). */
export function IsPositive(options?: ValidationOptions) {
  return numberRule((v) => v > 0, 'must be a positive number', options);
}

/** Checks that the value is a negative number (`< 0`). */
export function IsNegative(options?: ValidationOptions) {
  return numberRule((v) => v < 0, 'must be a negative number', options);
}

/** Checks that the value is a valid port number (`0` - `65535`). */
export function IsPort(options?: ValidationOptions) {
  return rule(
    (v) => {
      const port = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
      return Number.isInteger(port) && (port as number) >= 0 && (port as number) <= 65535;
    },
    'must be a port number',
    options,
  );
}

// ---------------------------------------------------------------------------
// String
// ---------------------------------------------------------------------------

/** Checks that the value is a string. */
export function IsString(options?: ValidationOptions) {
  return rule((v) => typeof v === 'string', 'must be a string', options);
}

/**
 * Checks that the string length is within `[min, max]`.
 * When `max` is omitted, the length must equal `min` (same as class-validator).
 */
export function Length(min: number, max?: number, options?: ValidationOptions) {
  const upper = max ?? min;
  expectSizeOption(min, 'Length');
  expectSizeOption(upper, 'Length');
  if (upper < min) {
    throw new Error('Length decorator max must be greater than or equal to min');
  }

  return stringRule(
    (v) => v.length >= min && v.length <= upper,
    max === undefined
      ? `must be exactly ${min} characters long`
      : `must be longer than or equal to ${min} and shorter than or equal to ${max} characters`,
    options,
    min,
    max,
  );
}

/** Checks that the string is at least `min` characters long. */
export function MinLength(min: number, options?: ValidationOptions) {
  expectSizeOption(min, 'MinLength');
  return stringRule((v) => v.length >= min, `must be longer than or equal to ${min} characters`, options, min);
}

/** Checks that the string is at most `max` characters long. */
export function MaxLength(max: number, options?: ValidationOptions) {
  expectSizeOption(max, 'MaxLength');
  return stringRule((v) => v.length <= max, `must be shorter than or equal to ${max} characters`, options, max);
}

const EMAIL_PATTERN =
  /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;

/** Checks that the value is an email address. */
export function IsEmail(options?: ValidationOptions) {
  return stringRule((v) => EMAIL_PATTERN.test(v), 'must be an email', options);
}

function isUrlString(value: string): boolean {
  try {
    const { protocol, hostname } = new URL(value);
    return ['http:', 'https:', 'ftp:'].includes(protocol) && hostname !== '';
  } catch {
    return false;
  }
}

/** Checks that the value is a URL (`http`, `https` or `ftp`). */
export function IsUrl(options?: ValidationOptions) {
  return stringRule(isUrlString, 'must be a URL address', options);
}

export type UUIDVersion = 'all' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

/** Checks that the value is a UUID. */
export function IsUUID(version: UUIDVersion = 'all', options?: ValidationOptions) {
  const digit = version === 'all' ? '[1-8]' : String(version);
  if (version !== 'all' && !/^[1-8]$/.test(digit)) {
    throw new Error('IsUUID decorator version must be "all" or a number between 1 and 8');
  }
  const pattern = new RegExp(`^[0-9a-f]{8}-[0-9a-f]{4}-${digit}[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$`, 'i');
  return stringRule((v) => pattern.test(v), 'must be a UUID', options, version);
}

/** Checks that the string matches the given pattern. */
export function Matches(pattern: RegExp | string, modifiers?: string, options?: ValidationOptions) {
  if (typeof pattern !== 'string' && !(pattern instanceof RegExp)) {
    throw new Error('Matches decorator requires a RegExp or string pattern');
  }
  const source = new RegExp(pattern, modifiers);
  // Avoid stateful `lastIndex` when `g` or `y` flags are supplied.
  const regex = new RegExp(source, source.flags.replace(/[gy]/g, ''));
  return stringRule((v) => regex.test(v), `must match ${regex} pattern`, options, pattern, modifiers);
}

/** Checks that the string contains only letters. */
export function IsAlpha(options?: ValidationOptions) {
  return stringRule((v) => /^[A-Za-z]+$/.test(v), 'must contain only letters (a-zA-Z)', options);
}

/** Checks that the string contains only letters and numbers. */
export function IsAlphanumeric(options?: ValidationOptions) {
  return stringRule((v) => /^[A-Za-z0-9]+$/.test(v), 'must contain only letters and numbers', options);
}

/** Checks that the string is a numeric string. */
export function IsNumberString(options?: ValidationOptions) {
  return stringRule((v) => /^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(v), 'must be a numeric string', options);
}

/** Checks that the string is uppercase. */
export function IsUppercase(options?: ValidationOptions) {
  return stringRule((v) => v !== '' && v === v.toUpperCase(), 'must be uppercase', options);
}

/** Checks that the string is lowercase. */
export function IsLowercase(options?: ValidationOptions) {
  return stringRule((v) => v !== '' && v === v.toLowerCase(), 'must be lowercase', options);
}

function isJsonString(value: string): boolean {
  try {
    JSON.parse(value);
    return true;
  } catch {
    return false;
  }
}

/** Checks that the value is a valid JSON string. */
export function IsJSON(options?: ValidationOptions) {
  return stringRule(isJsonString, 'must be a valid JSON string', options);
}

export interface IsBooleanStringOptions extends ValidationOptions {
  /**
   * Also accept numeric `0` / `1` strings.
   */
  allowNumeric?: boolean;
}

/** Checks that a string represents a boolean (`'true'` / `'false'`). */
export function IsBooleanString(options?: IsBooleanStringOptions) {
  const allowed = options?.allowNumeric ? ['true', 'false', '0', '1'] : ['true', 'false'];
  return stringRule((v) => allowed.includes(v), 'must be a boolean string', options);
}

// ---------------------------------------------------------------------------
// Date
// ---------------------------------------------------------------------------

/** Checks that the value is a valid `Date` instance. */
export function IsDate(options?: ValidationOptions) {
  return rule((v) => v instanceof Date && !Number.isNaN(v.getTime()), 'must be a Date instance', options);
}

const ISO_DATE_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;

function isIsoDateString(value: string): boolean {
  const match = ISO_DATE_PATTERN.exec(value);
  if (!match) {
    return false;
  }
  const [year, month, day, hour, minute, second] = match.slice(1).map((part) => Number(part ?? 0));
  // `Date` rolls invalid days over (Feb 30 -> Mar 2), so compare the parts back.
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day &&
    hour <= 23 &&
    minute <= 59 &&
    second <= 59
  );
}

/** Checks that the value is a valid ISO 8601 date string. */
export function IsDateString(options?: ValidationOptions) {
  return stringRule(isIsoDateString, 'must be a valid ISO 8601 date string', options);
}

// ---------------------------------------------------------------------------
// Enum / inclusion
// ---------------------------------------------------------------------------

/** Checks that the value is one of the given values. */
export function IsIn(values: readonly unknown[], options?: ValidationOptions) {
  if (!_isArray(values)) {
    throw new Error('IsIn decorator requires an array of values');
  }
  const allowed = [...values];
  return rule((v) => allowed.includes(v), oneOf(allowed), options, allowed);
}

/** Checks that the value is not one of the given values. */
export function IsNotIn(values: readonly unknown[], options?: ValidationOptions) {
  if (!_isArray(values)) {
    throw new Error('IsNotIn decorator requires an array of values');
  }
  const forbidden = [...values];
  return rule(
    (v) => !forbidden.includes(v),
    `should not be one of the following values: ${forbidden.map(String).join(', ')}`,
    options,
    forbidden,
  );
}

/** Checks that the value is a member of the enum. */
export function IsEnum(enumObject: object, options?: ValidationOptions) {
  if (!_isRecord(enumObject)) {
    throw new Error('IsEnum decorator requires an enum object');
  }
  // Exclude reverse mappings of numeric enums, e.g. `{ 0: 'A', A: 0 }`
  const values = Object.entries(enumObject)
    .filter(([key]) => !/^\d+$/.test(key))
    .map(([, value]) => value);
  return rule((v) => values.includes(v), oneOf(values), options, enumObject, values);
}

/** Checks that the value is strictly equal to the expected value. */
export function Equals(expected: unknown, options?: ValidationOptions) {
  return rule((v) => v === expected, `must be equal to ${String(expected)}`, options, expected);
}

/** Checks that the value is not strictly equal to the given value. */
export function NotEquals(expected: unknown, options?: ValidationOptions) {
  return rule((v) => v !== expected, `should not be equal to ${String(expected)}`, options, expected);
}

// ---------------------------------------------------------------------------
// Object
// ---------------------------------------------------------------------------

/** Checks that the value is a non-array object. */
export function IsObject(options?: ValidationOptions) {
  return rule(_isRecord, 'must be an object', options);
}

/** Checks that the value is a non-array object with at least one own enumerable key. */
export function IsNotEmptyObject(options?: ValidationOptions) {
  return rule((v) => _isRecord(v) && Object.keys(v).length > 0, 'must be a non-empty object', options);
}

/**
 * Validates nested objects. Combine with `@Type(() => ChildDto)` to convert the nested
 * plain value to a DTO first. Use `each: true` for a collection of objects.
 */
export function ValidateNested(options?: ValidationOptions) {
  return fieldList('checks', {
    check: (value, name) => {
      if (!_isRecord(value)) {
        return `${name} must be an object`;
      }
      validate(value);
      return undefined;
    },
    options,
    allowNil: true,
  });
}

// ---------------------------------------------------------------------------
// Array
// ---------------------------------------------------------------------------

/** Checks that the value is an array. */
export function IsArray(options?: ValidationOptions) {
  return rule(_isArray, 'must be an array', options);
}

/** Checks that the array has at least `n` elements. */
export function ArrayMinSize(n: number, options?: ValidationOptions) {
  expectSizeOption(n, 'ArrayMinSize');
  return arrayRule((v) => v.length >= n, `must contain at least ${n} elements`, options, n);
}

/** Checks that the array has at most `n` elements. */
export function ArrayMaxSize(n: number, options?: ValidationOptions) {
  expectSizeOption(n, 'ArrayMaxSize');
  return arrayRule((v) => v.length <= n, `must contain at most ${n} elements`, options, n);
}

/** Checks that the value is a non-empty array. */
export function ArrayNotEmpty(options?: ValidationOptions) {
  return arrayRule((v) => v.length > 0, 'must be a non-empty array', options);
}

/** Checks that the array contains the given value. */
export function ArrayContains(value: unknown, options?: ValidationOptions) {
  return arrayRule((v) => v.includes(value), `must contain ${String(value)} value`, options, value);
}

/** Checks that the array does not contain the given value. */
export function ArrayNotContains(value: unknown, options?: ValidationOptions) {
  return arrayRule((v) => !v.includes(value), `should not contain ${String(value)} value`, options, value);
}

/** Checks that all array elements are unique. An optional selector maps elements to their identity. */
export function ArrayUnique(
  selector?: (item: any, index?: number, array?: any[]) => unknown,
  options?: ValidationOptions,
) {
  return fieldList('checks', {
    check: (v, name) => {
      if (!_isArray(v)) {
        return `${name} must be an array`;
      }
      const keys = selector ? v.map(selector) : v;
      return new Set(keys).size === keys.length ? undefined : `${name} must contain unique values`;
    },
    options,
    constraints: [selector],
  });
}
