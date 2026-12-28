import { _hasOwn, _isArray, _isNil, _isRecord } from '@nestify-js/shared';
import type { Constructor } from '@nestify-js/shared';
import {
  fieldMeta,
  type ExposeOptions,
  type TransformFn,
} from './metadata.js';
import { getPlan, validateWithPlan, type CompiledField } from './validate.js';

export type { ExposeOptions, TransformFn, TransformFnParams } from './metadata.js';

export interface TypeOptions {
  /**
   * When `true` and the input value is an array, every element is converted to the target type.
   */
  each?: boolean;
}

/** Converts and validates a plain object (or array) in place, returning the same reference. */
export type Validator = (value: unknown) => unknown;

/** Convert a field value while processing a plain object (plain -> validated plain). */
export function Transform(fn: TransformFn) {
  if (typeof fn !== 'function') {
    throw new Error('Transform decorator requires a function');
  }
  return fieldMeta({ transform: fn });
}

/**
 * Specify the class (or built-in type) nested values should be converted to.
 * @example
 * ```typescript
 * class UserDto {
 *   @IsArray()
 *   @Type(() => AddressDto, { each: true })
 *   addresses!: AddressDto[];
 * }
 * ```
 */
export function Type(type: () => unknown, options?: TypeOptions) {
  if (typeof type !== 'function') {
    throw new Error('Type decorator requires a function');
  }
  return fieldMeta({ type, typeEach: options?.each === true });
}

/**
 * Read the value from an external property name on the incoming plain object.
 */
export function Expose(options?: ExposeOptions) {
  return fieldMeta({ exposeName: options?.name });
}

function sourceKeyOf(field: CompiledField, obj: unknown): PropertyKey {
  const name = field.exposeName;
  if (typeof name !== 'function') {
    return name ?? field.key;
  }
  const result = name(obj);
  if (typeof result !== 'string') {
    throw new Error('Expose decorator name function must return a string');
  }
  return result;
}

const validatorCache = new WeakMap<Constructor, Validator>();

function convert(type: unknown, value: unknown): unknown {
  if (_isNil(value)) {
    return value;
  }
  if (type === String || type === Number || type === Boolean) {
    return (type as (value: unknown) => unknown)(value);
  }
  if (type === Date) {
    return typeof value === 'string' || typeof value === 'number' ? new Date(value) : value;
  }
  if (typeof type === 'function' && !(value instanceof type)) {
    return compileValidator(type as Constructor)(value);
  }
  return value;
}

function convertTyped(field: CompiledField, value: unknown): unknown {
  const type = field.type!();
  if (!field.typeEach) {
    return convert(type, value);
  }
  if (!_isArray(value)) {
    return value;
  }
  for (let i = 0; i < value.length; i++) {
    value[i] = convert(type, value[i]);
  }
  return value;
}

function applyField(plain: Record<PropertyKey, unknown>, field: CompiledField): void {
  const sourceKey = sourceKeyOf(field, plain);
  if (!_hasOwn(plain, sourceKey)) {
    return;
  }

  let value = plain[sourceKey];
  if (field.type) {
    value = convertTyped(field, value);
  }
  if (field.transform) {
    value = field.transform({ value, key: field.key, obj: plain });
  }

  if (sourceKey !== field.key) {
    delete plain[sourceKey];
  }
  plain[field.key] = value;
}

function applyDefault(plain: Record<PropertyKey, unknown>, field: CompiledField): void {
  if (field.optional && field.defaultValue && _isNil(plain[field.key])) {
    plain[field.key] = field.defaultValue(plain);
  }
}

function convertSingle(plan: ReturnType<typeof getPlan>, plain: unknown): unknown {
  if (!_isRecord(plain)) {
    return plain;
  }

  for (const field of plan.fields) {
    applyField(plain, field);
  }
  for (const field of plan.fields) {
    applyDefault(plain, field);
  }

  validateWithPlan(plan, plain);
  return plain;
}

/**
 * Compile a DTO class into a reusable validator.
 * - The plan is built once per class and cached in a `WeakMap`
 * - The returned function converts and validates a plain object (or array) **in place**,
 *   without creating a DTO instance or copying undeclared fields
 * - `@Type`, `@Transform`, `@Expose` and `@IsOptional(default)` are applied before validation
 * @throws {ValidationError} on the first failing check
 */
export function compileValidator(cls: Constructor): Validator {
  if (typeof cls !== 'function') {
    throw new Error('compileValidator requires a class');
  }
  let validator = validatorCache.get(cls);
  if (validator === undefined) {
    const plan = getPlan(cls);
    validator = (input: unknown) => {
      if (_isArray(input)) {
        for (let i = 0; i < input.length; i++) {
          input[i] = convertSingle(plan, input[i]);
        }
        return input;
      }
      return convertSingle(plan, input);
    };
    validatorCache.set(cls, validator);
  }
  return validator;
}
