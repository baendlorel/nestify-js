import { _isRecord, _isNil } from '@nestify-js/shared';
import { construct, readInjected } from './context.js';
import { ValidationError } from './errors.js';
import { fieldMeta, getClassMetadata, getFieldMetas, updateFieldMeta } from './metadata.js';

/**
 * Build a field decorator that validates the initial value.
 * The callback returns an error message on failure, or `undefined` when the value is valid.
 */
function fieldDecorator(check: (value: unknown, name: string) => string | undefined) {
  return function <This, Value>(_: undefined, cx: ClassFieldDecoratorContext<This, Value>): (value: Value) => Value {
    const metadata = cx.metadata as object;
    const name = String(cx.name);
    // Register the field even without options, so that the transformer knows about it.
    updateFieldMeta(metadata, cx.name, {});

    return (initial: Value) => {
      const value = readInjected(metadata, cx.name, initial) as Value;
      const { optional, validateIf } = getFieldMetas(metadata).get(cx.name)!;
      const skipped = (optional && _isNil(value)) || (validateIf && !validateIf(value));
      const message = skipped ? undefined : check(value, name);
      if (message !== undefined) {
        throw new ValidationError(name, message);
      }
      return value;
    };
  };
}

/** A validator failing with `${field} ${message}`. */
function rule(test: (value: unknown) => boolean, message: string) {
  return fieldDecorator((value, name) => (test(value) ? undefined : `${name} ${message}`));
}

const numberRule = (test: (value: number) => boolean, message: string) =>
  rule((v) => typeof v === 'number' && test(v), message);

const stringRule = (test: (value: string) => boolean, message: string) =>
  rule((v) => typeof v === 'string' && test(v), message);

const arrayRule = (test: (value: unknown[]) => boolean, message: string) =>
  rule((v) => Array.isArray(v) && test(v), message);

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
 * @param message optional custom error message, defaults to `${field} validation failed`
 */
export function Validate(fn: (value: unknown) => any, message?: string) {
  if (typeof fn !== 'function') {
    throw new Error('Validate decorator requires a function');
  }

  return fieldDecorator((value, name) => {
    try {
      return fn(value) === false ? (message ?? `${name} validation failed`) : undefined;
    } catch (error) {
      if (error instanceof ValidationError) {
        throw error;
      }
      return message ?? (error instanceof Error ? error.message : String(error));
    }
  });
}

/**
 * Skip all other validation decorators on this field when the value is `null` or `undefined`.
 * Works regardless of decorator order.
 */
export function IsOptional() {
  return fieldMeta({ optional: true });
}

/**
 * Conditionally skip all other validation decorators on this field.
 * The condition is evaluated with the field value when the class is constructed.
 */
export function ValidateIf(condition: (value: unknown) => boolean) {
  if (typeof condition !== 'function') {
    throw new Error('ValidateIf decorator requires a function');
  }
  return fieldMeta({ validateIf: condition });
}

/** Checks that the value is not `null` or `undefined`. */
export function IsDefined() {
  return rule((v) => !_isNil(v), 'should not be null or undefined');
}

const isEmptyValue = (value: unknown) => value === '' || _isNil(value);

/** Checks that the value is not empty (`''`, `null` or `undefined`). */
export function IsNotEmpty() {
  return rule((v) => !isEmptyValue(v), 'should not be empty');
}

/** Checks that the value is empty (`''`, `null` or `undefined`). */
export function IsEmpty() {
  return rule(isEmptyValue, 'must be empty');
}

/** Checks that the value is a boolean. */
export function IsBoolean() {
  return rule((v) => typeof v === 'boolean', 'must be a boolean value');
}

// ---------------------------------------------------------------------------
// Number
// ---------------------------------------------------------------------------

/** Checks that the value is a number (finite). */
export function IsNumber() {
  return rule(Number.isFinite, 'must be a number');
}

/** Checks that the value is an integer. */
export function IsInt() {
  return rule(Number.isInteger, 'must be an integer number');
}

/** Checks that the value is greater than or equal to `n`. */
export function Min(n: number) {
  expectNumberOption(n, 'Min');
  return numberRule((v) => v >= n, `must be a number greater than or equal to ${n}`);
}

/** Checks that the value is less than or equal to `n`. */
export function Max(n: number) {
  expectNumberOption(n, 'Max');
  return numberRule((v) => v <= n, `must be a number less than or equal to ${n}`);
}

/** Checks that the value is a positive number (`> 0`). */
export function IsPositive() {
  return numberRule((v) => v > 0, 'must be a positive number');
}

/** Checks that the value is a negative number (`< 0`). */
export function IsNegative() {
  return numberRule((v) => v < 0, 'must be a negative number');
}

/** Checks that the value is a valid port number (`0` - `65535`). */
export function IsPort() {
  return rule((v) => {
    const port = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
    return Number.isInteger(port) && (port as number) >= 0 && (port as number) <= 65535;
  }, 'must be a port number');
}

// ---------------------------------------------------------------------------
// String
// ---------------------------------------------------------------------------

/** Checks that the value is a string. */
export function IsString() {
  return rule((v) => typeof v === 'string', 'must be a string');
}

/**
 * Checks that the string length is within `[min, max]`.
 * When `max` is omitted, the length must equal `min` (same as class-validator).
 */
export function Length(min: number, max?: number) {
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
  );
}

/** Checks that the string is at least `min` characters long. */
export function MinLength(min: number) {
  expectSizeOption(min, 'MinLength');
  return stringRule((v) => v.length >= min, `must be longer than or equal to ${min} characters`);
}

/** Checks that the string is at most `max` characters long. */
export function MaxLength(max: number) {
  expectSizeOption(max, 'MaxLength');
  return stringRule((v) => v.length <= max, `must be shorter than or equal to ${max} characters`);
}

const EMAIL_PATTERN =
  /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;

/** Checks that the value is an email address. */
export function IsEmail() {
  return stringRule((v) => EMAIL_PATTERN.test(v), 'must be an email');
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
export function IsUrl() {
  return stringRule(isUrlString, 'must be a URL address');
}

export type UUIDVersion = 'all' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

/** Checks that the value is a UUID. */
export function IsUUID(version: UUIDVersion = 'all') {
  const digit = version === 'all' ? '[1-8]' : String(version);
  if (version !== 'all' && !/^[1-8]$/.test(digit)) {
    throw new Error('IsUUID decorator version must be "all" or a number between 1 and 8');
  }
  const pattern = new RegExp(`^[0-9a-f]{8}-[0-9a-f]{4}-${digit}[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$`, 'i');
  return stringRule((v) => pattern.test(v), 'must be a UUID');
}

/** Checks that the string matches the given pattern. */
export function Matches(pattern: RegExp | string, modifiers?: string) {
  if (typeof pattern !== 'string' && !(pattern instanceof RegExp)) {
    throw new Error('Matches decorator requires a RegExp or string pattern');
  }
  const source = new RegExp(pattern, modifiers);
  // Avoid stateful `lastIndex` when `g` or `y` flags are supplied.
  const regex = new RegExp(source, source.flags.replace(/[gy]/g, ''));
  return stringRule((v) => regex.test(v), `must match ${regex} pattern`);
}

/** Checks that the string contains only letters. */
export function IsAlpha() {
  return stringRule((v) => /^[A-Za-z]+$/.test(v), 'must contain only letters (a-zA-Z)');
}

/** Checks that the string contains only letters and numbers. */
export function IsAlphanumeric() {
  return stringRule((v) => /^[A-Za-z0-9]+$/.test(v), 'must contain only letters and numbers');
}

/** Checks that the string is a numeric string. */
export function IsNumberString() {
  return stringRule((v) => /^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(v), 'must be a numeric string');
}

/** Checks that the string is uppercase. */
export function IsUppercase() {
  return stringRule((v) => v !== '' && v === v.toUpperCase(), 'must be uppercase');
}

/** Checks that the string is lowercase. */
export function IsLowercase() {
  return stringRule((v) => v !== '' && v === v.toLowerCase(), 'must be lowercase');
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
export function IsJSON() {
  return stringRule(isJsonString, 'must be a valid JSON string');
}

export interface IsBooleanStringOptions {
  /**
   * Also accept numeric `0` / `1` strings.
   */
  allowNumeric?: boolean;
}

/** Checks that a string represents a boolean (`'true'` / `'false'`). */
export function IsBooleanString(options?: IsBooleanStringOptions) {
  const allowed = options?.allowNumeric ? ['true', 'false', '0', '1'] : ['true', 'false'];
  return stringRule((v) => allowed.includes(v), 'must be a boolean string');
}

// ---------------------------------------------------------------------------
// Date
// ---------------------------------------------------------------------------

/** Checks that the value is a valid `Date` instance. */
export function IsDate() {
  return rule((v) => v instanceof Date && !Number.isNaN(v.getTime()), 'must be a Date instance');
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
export function IsDateString() {
  return stringRule(isIsoDateString, 'must be a valid ISO 8601 date string');
}

// ---------------------------------------------------------------------------
// Enum / inclusion
// ---------------------------------------------------------------------------

/** Checks that the value is one of the given values. */
export function IsIn(values: readonly unknown[]) {
  if (!Array.isArray(values)) {
    throw new Error('IsIn decorator requires an array of values');
  }
  const allowed = [...values];
  return rule((v) => allowed.includes(v), `must be one of the following values: ${allowed.map(String).join(', ')}`);
}

/** Checks that the value is not one of the given values. */
export function IsNotIn(values: readonly unknown[]) {
  if (!Array.isArray(values)) {
    throw new Error('IsNotIn decorator requires an array of values');
  }
  const forbidden = [...values];
  return rule(
    (v) => !forbidden.includes(v),
    `should not be one of the following values: ${forbidden.map(String).join(', ')}`,
  );
}

/** Checks that the value is a member of the enum. */
export function IsEnum(enumObject: object) {
  if (!_isRecord(enumObject)) {
    throw new Error('IsEnum decorator requires an enum object');
  }
  // Exclude reverse mappings of numeric enums, e.g. `{ 0: 'A', A: 0 }`
  return IsIn(
    Object.entries(enumObject)
      .filter(([key]) => !/^\d+$/.test(key))
      .map(([, value]) => value),
  );
}

/** Checks that the value is strictly equal to the expected value. */
export function Equals(expected: unknown) {
  return rule((v) => v === expected, `must be equal to ${String(expected)}`);
}

/** Checks that the value is not strictly equal to the given value. */
export function NotEquals(expected: unknown) {
  return rule((v) => v !== expected, `should not be equal to ${String(expected)}`);
}

// ---------------------------------------------------------------------------
// Object
// ---------------------------------------------------------------------------

/** Checks that the value is a non-array object. */
export function IsObject() {
  return rule(_isRecord, 'must be an object');
}

/** Checks that the value is a non-array object with at least one own enumerable key. */
export function IsNotEmptyObject() {
  return rule((v) => _isRecord(v) && Object.keys(v).length > 0, 'must be a non-empty object');
}

export interface ValidateNestedOptions {
  /**
   * When `true`, validates every item of an array instead of a single value.
   */
  each?: boolean;
}

/** Re-runs the field validators of an existing instance against its current values. */
function revalidate(instance: Record<PropertyKey, unknown>) {
  const cls: unknown = instance.constructor;
  if (getClassMetadata(cls)) {
    construct(cls as new () => unknown, instance);
  }
}

/**
 * Validates nested objects. Combined with `@Type(() => ChildDto)` the nested plain value
 * is converted to a DTO first, so its own decorators run during construction.
 */
export function ValidateNested(options?: ValidateNestedOptions) {
  const each = options?.each === true;

  return fieldDecorator((value, name) => {
    if (_isNil(value)) {
      return undefined;
    }
    if (each && !Array.isArray(value)) {
      return `${name} must be an array`;
    }
    for (const item of each ? (value as unknown[]) : [value]) {
      if (!_isRecord(item)) {
        return `${name} must be an object`;
      }
      revalidate(item);
    }
    return undefined;
  });
}

// ---------------------------------------------------------------------------
// Array
// ---------------------------------------------------------------------------

/** Checks that the value is an array. */
export function IsArray() {
  return rule(Array.isArray, 'must be an array');
}

/** Checks that the array has at least `n` elements. */
export function ArrayMinSize(n: number) {
  expectSizeOption(n, 'ArrayMinSize');
  return arrayRule((v) => v.length >= n, `must contain at least ${n} elements`);
}

/** Checks that the array has at most `n` elements. */
export function ArrayMaxSize(n: number) {
  expectSizeOption(n, 'ArrayMaxSize');
  return arrayRule((v) => v.length <= n, `must contain at most ${n} elements`);
}

/** Checks that the value is a non-empty array. */
export function ArrayNotEmpty() {
  return arrayRule((v) => v.length > 0, 'must be a non-empty array');
}

/** Checks that the array contains the given value. */
export function ArrayContains(value: unknown) {
  return arrayRule((v) => v.includes(value), `must contain ${String(value)} value`);
}

/** Checks that the array does not contain the given value. */
export function ArrayNotContains(value: unknown) {
  return arrayRule((v) => !v.includes(value), `should not contain ${String(value)} value`);
}

/** Checks that all array elements are unique. An optional selector maps elements to their identity. */
export function ArrayUnique(selector?: (item: any) => unknown) {
  return fieldDecorator((v, name) => {
    if (!Array.isArray(v)) {
      return `${name} must be an array`;
    }
    const keys = selector ? v.map((item) => selector(item)) : v;
    return new Set(keys).size === keys.length ? undefined : `${name} must contain unique values`;
  });
}
