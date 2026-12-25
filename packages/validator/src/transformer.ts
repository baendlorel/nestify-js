import { withTransformFrame } from './context.js';
import {
  getClassMetadata,
  getFieldMetas,
  updateFieldMeta,
  type ExposeOptions,
  type FieldMeta,
  type TransformFn,
  type TransformOptions,
} from './metadata.js';

export type { ExposeOptions, TransformFn, TransformFnParams, TransformOptions } from './metadata.js';

const isObject = (value: unknown): value is object => typeof value === 'object' && value !== null;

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
  if (options !== undefined && !isObject(options)) {
    throw new Error('Transform decorator options must be an object');
  }
  if (options?.toClassOnly && options?.toPlainOnly) {
    throw new Error('Transform decorator options cannot set both toClassOnly and toPlainOnly');
  }
  if (options?.groups !== undefined && !Array.isArray(options.groups)) {
    throw new Error('Transform decorator groups must be an array');
  }

  return function (_: undefined, cx: ClassFieldDecoratorContext) {
    updateFieldMeta(cx.metadata as object, cx.name, { transform: fn, transformOptions: options });
  };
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
  if (options !== undefined && !isObject(options)) {
    throw new Error('Type decorator options must be an object');
  }
  if (options?.each !== undefined && typeof options.each !== 'boolean') {
    throw new Error('Type decorator each option must be a boolean');
  }

  return function (_: undefined, cx: ClassFieldDecoratorContext) {
    updateFieldMeta(cx.metadata as object, cx.name, { type, typeEach: options?.each === true });
  };
}

/**
 * Expose a property with an external name during plain <-> class conversion.
 */
export function Expose(options?: ExposeOptions) {
  if (options !== undefined && !isObject(options)) {
    throw new Error('Expose decorator options must be an object');
  }
  if (options?.name !== undefined && typeof options.name !== 'string' && typeof options.name !== 'function') {
    throw new Error('Expose decorator name must be a string or function');
  }

  return function (_: undefined, cx: ClassFieldDecoratorContext) {
    updateFieldMeta(cx.metadata as object, cx.name, {
      expose: true,
      exposeName: options?.name,
    });
  };
}

/**
 * Exclude a property when converting a class instance to a plain object.
 */
export function Exclude() {
  return function (_: undefined, cx: ClassFieldDecoratorContext) {
    updateFieldMeta(cx.metadata as object, cx.name, { exclude: true });
  };
}

function resolveExposeName(
  name: string | ((obj: any) => string) | undefined,
  obj: object,
): PropertyKey | undefined {
  if (name === undefined) {
    return undefined;
  }
  if (typeof name === 'function') {
    const result = name(obj);
    if (typeof result !== 'string') {
      throw new Error('Expose decorator name function must return a string');
    }
    return result;
  }
  return name;
}

function shouldRunTransform(meta: FieldMeta, type: 'plainToClass' | 'classToPlain', options: { groups?: string[] }) {
  const transformOptions = meta.transformOptions;
  if (!transformOptions) {
    return true;
  }
  if (type === 'plainToClass' && transformOptions.toPlainOnly) {
    return false;
  }
  if (type === 'classToPlain' && transformOptions.toClassOnly) {
    return false;
  }
  if (transformOptions.groups && transformOptions.groups.length > 0) {
    const active = options.groups ?? [];
    return transformOptions.groups.some((group) => active.includes(group));
  }
  return true;
}

function convertSingle(type: unknown, value: unknown, options: PlainToInstanceOptions): unknown {
  if (value === undefined || value === null) {
    return value;
  }
  if (type === Date) {
    if (value instanceof Date) {
      return value;
    }
    if (typeof value === 'string' || typeof value === 'number') {
      return new Date(value);
    }
    return value;
  }
  if (type === String) {
    return typeof value === 'string' ? value : String(value);
  }
  if (type === Number) {
    return typeof value === 'number' ? value : Number(value);
  }
  if (type === Boolean) {
    return typeof value === 'boolean' ? value : Boolean(value);
  }
  if (typeof type === 'function') {
    if (value instanceof type) {
      return value;
    }
    if (isObject(value) && !Array.isArray(value)) {
      return plainToInstance(type as new (...args: any[]) => unknown, value, options);
    }
  }
  return value;
}

function convertValue(type: () => unknown, value: unknown, each: boolean, options: PlainToInstanceOptions) {
  if (value === undefined || value === null) {
    return value;
  }
  const resolvedType = type();
  if (each) {
    if (!Array.isArray(value)) {
      return value;
    }
    return value.map((item) => convertSingle(resolvedType, item, options));
  }
  return convertSingle(resolvedType, value, options);
}

function toClassSingle<T>(cls: new (...args: any[]) => T, plain: unknown, options: PlainToInstanceOptions): T {
  if (!isObject(plain) || Array.isArray(plain)) {
    return plain as T;
  }

  const metadata = getClassMetadata(cls);
  const metas = getFieldMetas(cls);
  const values = new Map<PropertyKey, unknown>();
  const consumed = new Set<PropertyKey>();
  const source = plain as Record<PropertyKey, unknown>;

  for (const [key, meta] of metas) {
    const exposeName = resolveExposeName(meta.exposeName, plain);
    const sourceKey = exposeName !== undefined ? exposeName : key;
    if (!Object.prototype.hasOwnProperty.call(source, sourceKey)) {
      continue;
    }
    consumed.add(sourceKey);

    let value: unknown = source[sourceKey];
    if (meta.type) {
      value = convertValue(meta.type, value, meta.typeEach === true, options);
    }
    if (meta.transform && shouldRunTransform(meta, 'plainToClass', options)) {
      value = meta.transform({
        value,
        key,
        obj: plain,
        type: 'plainToClass',
        options: options as Record<string, unknown>,
      });
    }
    values.set(key, value);
  }

  if (!options.excludeExtraneousValues) {
    for (const key of Reflect.ownKeys(source)) {
      if (consumed.has(key) || metas.has(key)) {
        continue;
      }
      values.set(key, source[key]);
    }
  }

  const instance = metadata
    ? withTransformFrame(metadata, values, () => new cls())
    : new cls();

  if (isObject(instance)) {
    for (const [key, value] of values) {
      try {
        (instance as Record<PropertyKey, unknown>)[key] = value;
      } catch {
        // Ignore read-only properties; their decorator initializers may already have set them.
      }
    }
  }

  return instance;
}

/**
 * Convert a plain object (or array of plain objects) into instances of `cls`.
 *
 * The conversion order for each field is:
 * 1. read the plain property (optionally via `@Expose({ name })`)
 * 2. convert the nested type when `@Type` is present
 * 3. run `@Transform` (respecting groups / direction)
 * 4. construct the class, which runs field validation decorators on the converted values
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

function toPlainValue(value: unknown, options: InstanceToPlainOptions, seen: WeakSet<object>): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => toPlainValue(item, options, seen));
  }
  if (!isObject(value) || value instanceof Date) {
    return value;
  }
  const proto = Object.getPrototypeOf(value);
  if (proto === Object.prototype || proto === null) {
    const result: Record<PropertyKey, unknown> = {};
    for (const key of Reflect.ownKeys(value)) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (descriptor && !descriptor.enumerable) {
        continue;
      }
      result[key] = toPlainValue((value as Record<PropertyKey, unknown>)[key], options, seen);
    }
    return result;
  }
  return instanceToPlainInternal(value, options, seen);
}

function instanceToPlainInternal(value: object, options: InstanceToPlainOptions, seen: WeakSet<object>): unknown {
  if (seen.has(value)) {
    return value;
  }
  seen.add(value);

  const cls = value.constructor;
  const metas = getFieldMetas(cls);
  const result: Record<PropertyKey, unknown> = {};

  for (const key of Reflect.ownKeys(value)) {
    if (typeof key === 'symbol') {
      continue;
    }
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (descriptor && !descriptor.enumerable) {
      continue;
    }
    const meta = metas.get(key);
    if (meta?.exclude && !meta.expose) {
      continue;
    }

    let fieldValue = (value as Record<PropertyKey, unknown>)[key];
    fieldValue = toPlainValue(fieldValue, options, seen);
    if (meta?.transform && shouldRunTransform(meta, 'classToPlain', options)) {
      fieldValue = meta.transform({
        value: fieldValue,
        key,
        obj: value,
        type: 'classToPlain',
        options: options as Record<string, unknown>,
      });
    }
    fieldValue = toPlainValue(fieldValue, options, seen);
    const exposedName = resolveExposeName(meta?.exposeName, value);
    result[exposedName !== undefined ? exposedName : key] = fieldValue;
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
  return toPlainValue(instance, options, new WeakSet());
}
