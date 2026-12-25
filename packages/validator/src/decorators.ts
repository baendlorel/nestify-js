import { readInjectedValue } from './context.js';
import { ValidationError } from './errors.js';
import { getFieldMetaFor, updateFieldMeta } from './metadata.js';
import { plainToInstance } from './transformer.js';

const nm = (cx: DecoratorContext) => String(cx.name);

const isObject = (value: unknown): value is object => typeof value === 'object' && value !== null;

function isOptionalValue(cx: ClassFieldDecoratorContext, value: unknown): boolean {
  if (value !== undefined && value !== null) {
    return false;
  }
  return getFieldMetaFor(cx.metadata as object, cx.name)?.optional === true;
}

/**
 * Build a field decorator that validates the initial value.
 * The callback returns an error message on failure, or `undefined` when the value is valid.
 */
function fieldDecorator(check: (value: unknown, name: string) => string | undefined) {
  return function <This, Value>(
    _: undefined,
    cx: ClassFieldDecoratorContext<This, Value>,
  ): (value: Value) => Value {
    const name = nm(cx);
    updateFieldMeta(cx.metadata as object, cx.name, { validated: true });
    return (value: Value) => {
      const resolved = readInjectedValue(cx.metadata as object, cx.name, value) as Value;
      if (isOptionalValue(cx, resolved)) {
        return resolved;
      }
      const condition = getFieldMetaFor(cx.metadata as object, cx.name)?.validateIf;
      if (condition && !condition(resolved)) {
        return resolved;
      }
      const message = check(resolved, name);
      if (message !== undefined) {
        throw new ValidationError(name, message);
      }
      return resolved;
    };
  };
}

function expectNumberOption(value: unknown, decorator: string): asserts value is number {
  if (typeof value !== 'number' || Number.isNaN(value)) {
    throw new Error(`${decorator} decorator requires a number`);
  }
}

function expectSizeOption(value: unknown, decorator: string): asserts value is number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw new Error(`${decorator} decorator requires a non-negative integer`);
  }
}

const display = (value: unknown) => String(value);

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
  if (message !== undefined && typeof message !== 'string') {
    throw new Error('Validate decorator message must be a string');
  }

  return fieldDecorator((value, name) => {
    try {
      if (fn(value) === false) {
        return message ?? `${name} validation failed`;
      }
    } catch (error) {
      if (error instanceof ValidationError) {
        throw error;
      }
      if (error instanceof Error) {
        return message ?? error.message;
      }
      return message ?? String(error);
    }
    return undefined;
  });
}

/**
 * Skip all other validation decorators on this field when the value is `null` or `undefined`.
 * Works regardless of decorator order.
 */
export function IsOptional() {
  return function (_: undefined, cx: ClassFieldDecoratorContext) {
    const metadata = cx.metadata;
    if (!isObject(metadata)) {
      return;
    }
    updateFieldMeta(metadata, cx.name, { optional: true });
  };
}

/** Checks that the value is not `null` or `undefined`. */
export function IsDefined() {
  return fieldDecorator((v, name) =>
    v === undefined || v === null ? `${name} should not be null or undefined` : undefined,
  );
}

/** Checks that the value is not empty (`''`, `null` or `undefined`). */
export function IsNotEmpty() {
  return fieldDecorator((v, name) => (v === '' || v === null || v === undefined ? `${name} should not be empty` : undefined));
}

/** Checks that the value is empty (`''`, `null` or `undefined`). */
export function IsEmpty() {
  return fieldDecorator((v, name) => (v === '' || v === null || v === undefined ? undefined : `${name} must be empty`));
}

// ---------------------------------------------------------------------------
// Number
// ---------------------------------------------------------------------------

/** Checks that the value is a number (finite). */
export function IsNumber() {
  return fieldDecorator((v, name) => (typeof v === 'number' && Number.isFinite(v) ? undefined : `${name} must be a number`));
}

/** Checks that the value is an integer. */
export function IsInt() {
  return fieldDecorator((v, name) =>
    typeof v === 'number' && Number.isInteger(v) ? undefined : `${name} must be an integer number`,
  );
}

/** Checks that the value is greater than or equal to `n`. */
export function Min(n: number) {
  expectNumberOption(n, 'Min');
  return fieldDecorator((v, name) =>
    typeof v === 'number' && !Number.isNaN(v) && v >= n
      ? undefined
      : `${name} must be a number greater than or equal to ${n}`,
  );
}

/** Checks that the value is less than or equal to `n`. */
export function Max(n: number) {
  expectNumberOption(n, 'Max');
  return fieldDecorator((v, name) =>
    typeof v === 'number' && !Number.isNaN(v) && v <= n
      ? undefined
      : `${name} must be a number less than or equal to ${n}`,
  );
}

/** Checks that the value is a positive number (`> 0`). */
export function IsPositive() {
  return fieldDecorator((v, name) =>
    typeof v === 'number' && !Number.isNaN(v) && v > 0 ? undefined : `${name} must be a positive number`,
  );
}

/** Checks that the value is a negative number (`< 0`). */
export function IsNegative() {
  return fieldDecorator((v, name) =>
    typeof v === 'number' && !Number.isNaN(v) && v < 0 ? undefined : `${name} must be a negative number`,
  );
}

/** Checks that the value is a valid port number (`0` - `65535`). */
export function IsPort() {
  return fieldDecorator((v, name) => {
    const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
    const ok = typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 65535;
    return ok ? undefined : `${name} must be a port number`;
  });
}

// ---------------------------------------------------------------------------
// String
// ---------------------------------------------------------------------------

/** Checks that the value is a string. */
export function IsString() {
  return fieldDecorator((v, name) => (typeof v === 'string' ? undefined : `${name} must be a string`));
}

/** Checks that the value is a boolean. */
export function IsBoolean() {
  return fieldDecorator((v, name) => (typeof v === 'boolean' ? undefined : `${name} must be a boolean value`));
}

/**
 * Checks that the string length is within `[min, max]`.
 * When `max` is omitted, the length must equal `min` (same as class-validator).
 */
export function Length(min: number, max?: number) {
  expectSizeOption(min, 'Length');
  const upper = max ?? min;
  expectSizeOption(upper, 'Length');
  if (upper < min) {
    throw new Error('Length decorator max must be greater than or equal to min');
  }

  const message =
    max === undefined
      ? (name: string) => `${name} must be exactly ${min} characters long`
      : (name: string) =>
          `${name} must be longer than or equal to ${min} and shorter than or equal to ${max} characters`;

  return fieldDecorator((v, name) => {
    if (typeof v !== 'string' || v.length < min || v.length > upper) {
      return message(name);
    }
    return undefined;
  });
}

/** Checks that the string is at least `min` characters long. */
export function MinLength(min: number) {
  expectSizeOption(min, 'MinLength');
  return fieldDecorator((v, name) =>
    typeof v === 'string' && v.length >= min
      ? undefined
      : `${name} must be longer than or equal to ${min} characters`,
  );
}

/** Checks that the string is at most `max` characters long. */
export function MaxLength(max: number) {
  expectSizeOption(max, 'MaxLength');
  return fieldDecorator((v, name) =>
    typeof v === 'string' && v.length <= max
      ? undefined
      : `${name} must be shorter than or equal to ${max} characters`,
  );
}

const EMAIL_PATTERN =
  /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;

/** Checks that the value is an email address. */
export function IsEmail() {
  return fieldDecorator((v, name) =>
    typeof v === 'string' && EMAIL_PATTERN.test(v) ? undefined : `${name} must be an email`,
  );
}

function isUrlString(value: unknown): boolean {
  if (typeof value !== 'string') {
    return false;
  }
  try {
    const url = new URL(value);
    return (
      (url.protocol === 'http:' || url.protocol === 'https:' || url.protocol === 'ftp:') && url.hostname.length > 0
    );
  } catch {
    return false;
  }
}

/** Checks that the value is a URL (`http`, `https` or `ftp`). */
export function IsUrl() {
  return fieldDecorator((v, name) => (isUrlString(v) ? undefined : `${name} must be a URL address`));
}

export type UUIDVersion = 'all' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

/** Checks that the value is a UUID. */
export function IsUUID(version: UUIDVersion = 'all') {
  let versionPart = '[1-8]';
  if (version !== 'all') {
    const raw = typeof version === 'number' ? String(version) : version;
    if (typeof raw !== 'string' || !/^[1-8]$/.test(raw)) {
      throw new Error('IsUUID decorator version must be "all" or a number between 1 and 8');
    }
    versionPart = raw;
  }
  const pattern = new RegExp(
    `^[0-9a-f]{8}-[0-9a-f]{4}-${versionPart}[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$`,
    'i',
  );
  return fieldDecorator((v, name) =>
    typeof v === 'string' && pattern.test(v) ? undefined : `${name} must be a UUID`,
  );
}

/** Checks that the string matches the given pattern. */
export function Matches(pattern: RegExp | string, modifiers?: string) {
  if (typeof pattern !== 'string' && !(pattern instanceof RegExp)) {
    throw new Error('Matches decorator requires a RegExp or string pattern');
  }
  if (modifiers !== undefined && typeof modifiers !== 'string') {
    throw new Error('Matches decorator modifiers must be a string');
  }

  let regex: RegExp;
  if (typeof pattern === 'string') {
    regex = new RegExp(pattern, modifiers);
  } else {
    regex = new RegExp(pattern.source, modifiers ?? pattern.flags);
  }
  // Avoid stateful `lastIndex` when `g` or `y` flags are supplied.
  const safeRegex = new RegExp(regex.source, regex.flags.replace(/[gy]/g, ''));
  const source = safeRegex.toString();

  return fieldDecorator((v, name) =>
    typeof v === 'string' && safeRegex.test(v) ? undefined : `${name} must match ${source} pattern`,
  );
}

/** Checks that the string contains only letters. */
export function IsAlpha() {
  return fieldDecorator((v, name) =>
    typeof v === 'string' && /^[A-Za-z]+$/.test(v) ? undefined : `${name} must contain only letters (a-zA-Z)`,
  );
}

/** Checks that the string contains only letters and numbers. */
export function IsAlphanumeric() {
  return fieldDecorator((v, name) =>
    typeof v === 'string' && /^[A-Za-z0-9]+$/.test(v)
      ? undefined
      : `${name} must contain only letters and numbers`,
  );
}

/** Checks that the string is a numeric string. */
export function IsNumberString() {
  return fieldDecorator((v, name) =>
    typeof v === 'string' && /^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(v) ? undefined : `${name} must be a numeric string`,
  );
}

/** Checks that the string is uppercase. */
export function IsUppercase() {
  return fieldDecorator((v, name) =>
    typeof v === 'string' && v.length > 0 && v === v.toUpperCase() ? undefined : `${name} must be uppercase`,
  );
}

/** Checks that the string is lowercase. */
export function IsLowercase() {
  return fieldDecorator((v, name) =>
    typeof v === 'string' && v.length > 0 && v === v.toLowerCase() ? undefined : `${name} must be lowercase`,
  );
}

/** Checks that the value is a valid JSON string. */
export function IsJSON() {
  return fieldDecorator((v, name) => {
    if (typeof v !== 'string') {
      return `${name} must be a valid JSON string`;
    }
    try {
      JSON.parse(v);
      return undefined;
    } catch {
      return `${name} must be a valid JSON string`;
    }
  });
}

// ---------------------------------------------------------------------------
// Date
// ---------------------------------------------------------------------------

/** Checks that the value is a valid `Date` instance. */
export function IsDate() {
  return fieldDecorator((v, name) =>
    v instanceof Date && !Number.isNaN(v.getTime()) ? undefined : `${name} must be a Date instance`,
  );
}

const ISO_DATE_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;

/** Checks that the value is a valid ISO 8601 date string. */
export function IsDateString() {
  return fieldDecorator((v, name) => {
    if (typeof v !== 'string') {
      return `${name} must be a valid ISO 8601 date string`;
    }
    const match = ISO_DATE_PATTERN.exec(v);
    if (!match) {
      return `${name} must be a valid ISO 8601 date string`;
    }
    const [, year, month, day, hour, minute, second] = match;
    const y = Number(year);
    const m = Number(month);
    const d = Number(day);
    const calendar = new Date(Date.UTC(y, m - 1, d));
    const validCalendar = calendar.getUTCFullYear() === y && calendar.getUTCMonth() === m - 1 && calendar.getUTCDate() === d;
    const validTime =
      hour === undefined ||
      (Number(hour) <= 23 && Number(minute) <= 59 && (second === undefined || Number(second) <= 59));
    return validCalendar && validTime ? undefined : `${name} must be a valid ISO 8601 date string`;
  });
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
  const list = allowed.map(display).join(', ');
  return fieldDecorator((v, name) =>
    allowed.includes(v) ? undefined : `${name} must be one of the following values: ${list}`,
  );
}

/** Checks that the value is not one of the given values. */
export function IsNotIn(values: readonly unknown[]) {
  if (!Array.isArray(values)) {
    throw new Error('IsNotIn decorator requires an array of values');
  }
  const forbidden = [...values];
  const list = forbidden.map(display).join(', ');
  return fieldDecorator((v, name) =>
    forbidden.includes(v) ? `${name} should not be one of the following values: ${list}` : undefined,
  );
}

/** Checks that the value is a member of the enum. */
export function IsEnum(enumObject: object) {
  if (!isObject(enumObject) || Array.isArray(enumObject)) {
    throw new Error('IsEnum decorator requires an enum object');
  }
  // Exclude reverse mappings of numeric enums, e.g. `{ 0: 'A', A: 0 }`
  const values = Object.keys(enumObject)
    .filter((key) => !/^\d+$/.test(key))
    .map((key) => (enumObject as Record<string, unknown>)[key]);
  const allowed = new Set(values);
  const list = values.map(display).join(', ');
  return fieldDecorator((v, name) =>
    allowed.has(v) ? undefined : `${name} must be one of the following values: ${list}`,
  );
}

/** Checks that the value is strictly equal to the expected value. */
export function Equals(expected: unknown) {
  return fieldDecorator((v, name) =>
    v === expected ? undefined : `${name} must be equal to ${display(expected)}`,
  );
}

/** Checks that the value is not strictly equal to the given value. */
export function NotEquals(expected: unknown) {
  return fieldDecorator((v, name) =>
    v !== expected ? undefined : `${name} should not be equal to ${display(expected)}`,
  );
}

// ---------------------------------------------------------------------------
// Object
// ---------------------------------------------------------------------------

/** Checks that the value is a non-array object. */
export function IsObject() {
  return fieldDecorator((v, name) =>
    isObject(v) && !Array.isArray(v) ? undefined : `${name} must be an object`,
  );
}

/** Checks that the value is a non-array object with at least one own enumerable key. */
export function IsNotEmptyObject() {
  return fieldDecorator((v, name) =>
    isObject(v) && !Array.isArray(v) && Object.keys(v).length > 0
      ? undefined
      : `${name} must be a non-empty object`,
  );
}

// ---------------------------------------------------------------------------
// Array
// ---------------------------------------------------------------------------

/** Checks that the value is an array. */
export function IsArray() {
  return fieldDecorator((v, name) => (Array.isArray(v) ? undefined : `${name} must be an array`));
}

/** Checks that the array has at least `n` elements. */
export function ArrayMinSize(n: number) {
  expectSizeOption(n, 'ArrayMinSize');
  return fieldDecorator((v, name) =>
    Array.isArray(v) && v.length >= n
      ? undefined
      : `${name} must contain at least ${n} elements`,
  );
}

/** Checks that the array has at most `n` elements. */
export function ArrayMaxSize(n: number) {
  expectSizeOption(n, 'ArrayMaxSize');
  return fieldDecorator((v, name) =>
    Array.isArray(v) && v.length <= n
      ? undefined
      : `${name} must contain at most ${n} elements`,
  );
}

/** Checks that the value is a non-empty array. */
export function ArrayNotEmpty() {
  return fieldDecorator((v, name) =>
    Array.isArray(v) && v.length > 0 ? undefined : `${name} must be a non-empty array`,
  );
}

/** Checks that the array contains the given value. */
export function ArrayContains(value: unknown) {
  return fieldDecorator((v, name) =>
    Array.isArray(v) && v.includes(value)
      ? undefined
      : `${name} must contain ${display(value)} value`,
  );
}

/** Checks that the array does not contain the given value. */
export function ArrayNotContains(value: unknown) {
  return fieldDecorator((v, name) =>
    Array.isArray(v) && !v.includes(value)
      ? undefined
      : `${name} should not contain ${display(value)} value`,
  );
}

/** Checks that all array elements are unique. An optional selector maps elements to their identity. */
export function ArrayUnique(selector?: (item: any) => unknown) {
  if (selector !== undefined && typeof selector !== 'function') {
    throw new Error('ArrayUnique decorator selector must be a function');
  }
  return fieldDecorator((v, name) => {
    if (!Array.isArray(v)) {
      return `${name} must be an array`;
    }
    const seen = new Set<unknown>();
    for (const item of v) {
      const key = selector ? selector(item) : item;
      if (seen.has(key)) {
        return `${name} must contain unique values`;
      }
      seen.add(key);
    }
    return undefined;
  });
}

export interface ValidateNestedOptions {
  /**
   * When `true`, validates every item of an array instead of a single value.
   */
  each?: boolean;
}

/**
 * Validates nested objects. Combined with `@Type(() => ChildDto)` the nested plain value
 * is converted to a DTO first, so its own decorators run during construction.
 */
export function ValidateNested(options?: ValidateNestedOptions) {
  if (options !== undefined && !isObject(options)) {
    throw new Error('ValidateNested decorator options must be an object');
  }
  if (options?.each !== undefined && typeof options.each !== 'boolean') {
    throw new Error('ValidateNested decorator each option must be a boolean');
  }
  const each = options?.each === true;

  return function <This, Value>(_: undefined, cx: ClassFieldDecoratorContext<This, Value>) {
    updateFieldMeta(cx.metadata as object, cx.name, { validated: true, validateNested: true });

    return (value: Value) => {
      const resolved = readInjectedValue(cx.metadata as object, cx.name, value) as unknown;
      if (isOptionalValue(cx, resolved)) {
        return resolved as Value;
      }
      const name = nm(cx);

      if (resolved === undefined || resolved === null) {
        return resolved as Value;
      }

      if (each) {
        if (!Array.isArray(resolved)) {
          return resolved as Value;
        }
        if (resolved.length === 0) {
          return resolved as Value;
        }
        for (const item of resolved) {
          validateNestedItem(item, name);
        }
        return resolved as Value;
      }

      validateNestedItem(resolved, name);
      return resolved as Value;
    };
  };
}

function validateNestedItem(item: unknown, fieldName: string) {
  if (!isObject(item)) {
    throw new ValidationError(fieldName, `${fieldName} must be an object`);
  }
  const cls = (item as { constructor?: unknown }).constructor;
  if (typeof cls === 'function' && cls !== Object) {
    // Re-constructing re-runs field validation decorators against the instance's own values.
    plainToInstance(cls as new (...args: any[]) => object, item);
  }
}

/**
 * Conditionally skip all other validation decorators on this field.
 * The condition is evaluated with the field value when the class is constructed.
 */
export function ValidateIf(condition: (value: unknown) => boolean) {
  if (typeof condition !== 'function') {
    throw new Error('ValidateIf decorator requires a function');
  }

  return function <This, Value>(_: undefined, cx: ClassFieldDecoratorContext<This, Value>) {
    updateFieldMeta(cx.metadata as object, cx.name, {
      validated: true,
      validateIf: condition,
    });
  };
}

export interface IsBooleanStringOptions {
  /**
   * Also accept numeric `0` / `1` strings.
   */
  allowNumeric?: boolean;
}

/** Checks that a string represents a boolean (`'true'` / `'false'`). */
export function IsBooleanString(options?: IsBooleanStringOptions) {
  if (options !== undefined && !isObject(options)) {
    throw new Error('IsBooleanString decorator options must be an object');
  }
  const allowNumeric = options?.allowNumeric === true;

  return fieldDecorator((v, name) => {
    if (typeof v !== 'string') {
      return `${name} must be a boolean string`;
    }
    if (v === 'true' || v === 'false') {
      return undefined;
    }
    if (allowNumeric && (v === '0' || v === '1')) {
      return undefined;
    }
    return `${name} must be a boolean string`;
  });
}
