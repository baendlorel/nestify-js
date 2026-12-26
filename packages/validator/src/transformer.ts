import { _isNil, _isRecord, _metaGetByClass, sym } from '@nestify-js/shared';
import {
  fieldMeta,
  type ExposeOptions,
  type FieldMeta,
  type TransformationType,
  type TransformFn,
  type TransformOptions,
} from './metadata.js';
import { validate } from './validate.js';

export type { ExposeOptions, TransformFn, TransformFnParams, TransformOptions } from './metadata.js';

export interface TypeOptions {
  /**
   * When `true` and the input value is an array, every element is converted to the target type.
   */
  each?: boolean;
}

export interface PlainToInstanceOptions {
  /**
   * Active transform groups. `@Transform(..., { groups })` only runs when groups intersect.
   */
  groups?: string[];
  /**
   * Drop properties that have no metadata instead of copying them to the instance.
   */
  excludeExtraneousValues?: boolean;
}

export interface InstanceToPlainOptions {
  /**
   * Active transform groups.
   */
  groups?: string[];
}

/**
 * Convert a decorated field value while building a class instance (plain -> class).
 */
export function Transform(fn: TransformFn, options?: TransformOptions) {
  if (typeof fn !== 'function') {
    throw new Error('Transform decorator requires a function');
  }
  if (options?.toClassOnly && options.toPlainOnly) {
    throw new Error('Transform decorator options cannot set both toClassOnly and toPlainOnly');
  }
  return fieldMeta({ transform: fn, transformOptions: options });
}

/**
 * Specify the class (or built-in type) nested plain values should be converted to.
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
 * Expose a property with an external name during plain <-> class conversion.
 */
export function Expose(options?: ExposeOptions) {
  return fieldMeta({ expose: true, exposeName: options?.name });
}

/**
 * Exclude a property when converting a class instance to a plain object.
 */
export function Exclude() {
  return fieldMeta({ exclude: true });
}

/** Conversion options of every field of a class. */
const fieldMetas = (cls: new (...args: any[]) => unknown) =>
  _metaGetByClass<Record<PropertyKey, FieldMeta>>(cls, [sym.transformer]) ?? {};

function exposedKey(meta: FieldMeta | undefined, key: PropertyKey, obj: object): PropertyKey {
  const name = meta?.exposeName;
  if (typeof name !== 'function') {
    return name ?? key;
  }
  const result = name(obj);
  if (typeof result !== 'string') {
    throw new Error('Expose decorator name function must return a string');
  }
  return result;
}

/** The field's transform, if it applies to this direction and the active groups. */
function activeTransform(
  meta: FieldMeta | undefined,
  type: TransformationType,
  { groups: active = [] }: { groups?: string[] },
): TransformFn | undefined {
  const { toClassOnly, toPlainOnly, groups } = meta?.transformOptions ?? {};
  const wrongDirection = type === 'plainToClass' ? toPlainOnly : toClassOnly;
  const wrongGroup = groups?.length && !groups.some((group) => active.includes(group));
  return wrongDirection || wrongGroup ? undefined : meta?.transform;
}

function convert(type: unknown, value: unknown, options: PlainToInstanceOptions): unknown {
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
    return toClassSingle(type as new (...args: any[]) => unknown, value, options);
  }
  return value;
}

function convertTyped(meta: FieldMeta, value: unknown, options: PlainToInstanceOptions): unknown {
  const type = meta.type!();
  if (!meta.typeEach) {
    return convert(type, value, options);
  }
  return Array.isArray(value) ? value.map((item) => convert(type, item, options)) : value;
}

function toClassSingle<T>(cls: new (...args: any[]) => T, plain: unknown, options: PlainToInstanceOptions): T {
  if (!_isRecord(plain)) {
    return plain as T;
  }

  const metas = fieldMetas(cls);
  const conditions = _metaGetByClass<object>(cls, [sym.validator]) ?? {};
  const fields = new Set([...Reflect.ownKeys(conditions), ...Reflect.ownKeys(metas)]);
  const consumed = new Set<PropertyKey>();
  const instance = new cls() as object;

  for (const key of fields) {
    const meta = metas[key];
    const sourceKey = exposedKey(meta, key, plain);
    if (!Object.hasOwn(plain, sourceKey)) {
      continue;
    }
    consumed.add(sourceKey);

    const value = meta?.type ? convertTyped(meta, plain[sourceKey], options) : plain[sourceKey];
    const transform = activeTransform(meta, 'plainToClass', options);
    // Unlike assignment, `Reflect.set` does not throw on read-only properties.
    Reflect.set(
      instance,
      key,
      transform
        ? transform({ value, key, obj: plain, type: 'plainToClass', options: options as Record<string, unknown> })
        : value,
    );
  }

  if (!options.excludeExtraneousValues) {
    for (const key of Reflect.ownKeys(plain)) {
      // Assigning `__proto__` would replace the prototype and with it the validation rules.
      if (!consumed.has(key) && !fields.has(key) && key !== '__proto__') {
        Reflect.set(instance, key, plain[key]);
      }
    }
  }

  validate(instance);
  return instance as T;
}

/**
 * Convert a plain object (or array of plain objects) into instances of `cls`.
 *
 * The conversion order for each field is:
 * 1. read the plain property (optionally via `@Expose({ name })`)
 * 2. convert the nested type when `@Type` is present
 * 3. run `@Transform` (respecting groups / direction)
 * 4. assign the values to a new instance and `validate` it
 */
export function plainToInstance<T>(
  cls: new (...args: any[]) => T,
  plain: unknown[],
  options?: PlainToInstanceOptions,
): T[];
export function plainToInstance<T>(cls: new (...args: any[]) => T, plain: unknown, options?: PlainToInstanceOptions): T;
export function plainToInstance<T>(
  cls: new (...args: any[]) => T,
  plain: unknown,
  options: PlainToInstanceOptions = {},
): T | T[] {
  if (typeof cls !== 'function') {
    throw new Error('plainToInstance requires a class');
  }
  if (Array.isArray(plain)) {
    return plain.map((item) => toClassSingle(cls, item, options));
  }
  return toClassSingle(cls, plain, options);
}

/**
 * @param seen converted result of every visited object, so that repeated and circular
 *   references never fall back to the raw instance (which would leak excluded fields).
 */
function toPlain(value: unknown, options: InstanceToPlainOptions, seen: Map<object, unknown>): unknown {
  if (typeof value !== 'object' || value === null || value instanceof Date) {
    return value;
  }
  if (seen.has(value)) {
    return seen.get(value);
  }

  if (Array.isArray(value)) {
    const items: unknown[] = [];
    seen.set(value, items);
    for (const item of value) {
      items.push(toPlain(item, options, seen));
    }
    return items;
  }

  const result: Record<PropertyKey, unknown> = {};
  seen.set(value, result);

  const proto = Object.getPrototypeOf(value);
  const isPlainObject = proto === Object.prototype || proto === null;
  const metas = fieldMetas(proto?.constructor);

  for (const key of Reflect.ownKeys(value)) {
    // Symbol keys are only kept on plain objects.
    if (!Object.prototype.propertyIsEnumerable.call(value, key) || (typeof key === 'symbol' && !isPlainObject)) {
      continue;
    }
    const meta = metas[key];
    if (meta?.exclude && !meta.expose) {
      continue;
    }

    let field = toPlain((value as Record<PropertyKey, unknown>)[key], options, seen);
    const transform = activeTransform(meta, 'classToPlain', options);
    if (transform) {
      const params = { value: field, key, obj: value, options: options as Record<string, unknown> };
      field = toPlain(transform({ ...params, type: 'classToPlain' }), options, seen);
    }
    result[exposedKey(meta, key, value)] = field;
  }
  return result;
}

/**
 * Convert a class instance (or array of instances) into a plain object.
 * `@Transform` runs with `type: 'classToPlain'` and `@Exclude` fields are omitted.
 */
export function instanceToPlain<T>(instance: T[], options?: InstanceToPlainOptions): unknown[];
export function instanceToPlain<T>(instance: T, options?: InstanceToPlainOptions): unknown;
export function instanceToPlain<T>(instance: T, options: InstanceToPlainOptions = {}): unknown {
  return toPlain(instance, options, new Map());
}
