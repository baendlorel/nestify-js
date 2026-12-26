import { _isNil, _metaGet, _metaGetByClass, _metaSet, sym, type Constructor } from '@nestify-js/shared';

export type TransformationType = 'plainToClass' | 'classToPlain';

export interface TransformFnParams {
  /**
   * The value being transformed.
   */
  value: any;
  /**
   * The property key currently processed.
   */
  key: PropertyKey;
  /**
   * The source object (plain object for `plainToClass`, class instance for `classToPlain`).
   */
  obj: any;
  /**
   * Direction of the transformation.
   */
  type: TransformationType;
  /**
   * The options passed to `plainToInstance` / `instanceToPlain`.
   */
  options: Record<string, unknown>;
}

export type TransformFn = (params: TransformFnParams) => unknown;

export interface TransformOptions {
  /**
   * Only run the transform when converting a class instance to a plain object.
   */
  toPlainOnly?: boolean;
  /**
   * Only run the transform when converting a plain object to a class instance.
   */
  toClassOnly?: boolean;
  /**
   * Groups (matched against the `groups` option passed to the transformer).
   */
  groups?: string[];
}

export interface ExposeOptions {
  /**
   * External property name used when converting from/to plain objects.
   * - When converting plain -> class, values stored under this name are assigned to the property.
   * - When converting class -> plain, the property is emitted under this name.
   */
  name?: string | ((obj: any) => string);
}

export interface ValidationArguments {
  /** The value of the property, also when `each` checks its items. */
  value: any;
  property: string;
  /** Class name of `object`. */
  targetName: string;
  object: object;
  /** Values the decorator was configured with, e.g. `[n]` for `@Min(n)`. */
  constraints: unknown[];
}

export interface ValidationOptions {
  /** Check every item of an array, `Set` or `Map`. Other values are checked themselves. */
  each?: boolean;
  /** Replaces the default message. `$value`, `$property`, `$target` and `$constraint1`... are substituted. */
  message?: string | ((args: ValidationArguments) => string);
  /** Passed through to `ValidationError.context`. */
  context?: any;
}

/** Returns an error message on failure, or `undefined` when the value is valid. */
export type Check = (value: unknown, name: string) => string | undefined;

/** One validation decorator of a field. */
export interface Rule {
  check: Check;
  options?: ValidationOptions;
  constraints?: unknown[];
  /** Pass `null` / `undefined` without running the check. */
  allowNil?: boolean;
}

/** Everything registered on one field, stored at `[sym.validator, fieldName]`. */
export interface FieldMeta {
  checks?: Rule[];
  /** Skip the checks when the value is `null` or `undefined`. */
  optional?: boolean;
  /** When optional and the value is nil, call this with the raw plain object to produce a default. */
  defaultValue?: (raw: any) => unknown;
  /** Skip the checks unless all of these return a truthy value. */
  when?: Array<(value: unknown) => boolean>;
  type?: () => unknown;
  typeEach?: boolean;
  transform?: TransformFn;
  transformOptions?: TransformOptions;
  expose?: boolean;
  exposeName?: string | ((obj: any) => string);
  exclude?: boolean;
}

const fieldMetasCache = new WeakMap<Constructor, Record<PropertyKey, FieldMeta>>();

/**
 * Metadata of every decorated field of a class, cached per class.
 * Decorators run while the class is defined, so the metadata never changes afterwards.
 */
export const fieldMetas = (cls: Constructor): Record<PropertyKey, FieldMeta> => {
  if (_isNil(cls)) {
    return {};
  }
  let metas = fieldMetasCache.get(cls);
  if (metas === undefined) {
    metas = _metaGetByClass<Record<PropertyKey, FieldMeta>>(cls, [sym.validator]) ?? {};
    fieldMetasCache.set(cls, metas);
  }
  return metas;
};

/** Build a field decorator setting properties of the field metadata. */
export function fieldMeta(values: FieldMeta) {
  return (_: undefined, cx: ClassFieldDecoratorContext) => {
    for (const [prop, value] of Object.entries(values)) {
      _metaSet(cx, [sym.validator, cx.name, prop], value);
    }
  };
}

/** Build a field decorator adding `item` to a list of the field metadata. */
export function fieldList<K extends 'checks' | 'when'>(prop: K, item: NonNullable<FieldMeta[K]>[number]) {
  return <This, Value>(_: undefined, cx: ClassFieldDecoratorContext<This, Value>): void => {
    const keys = [sym.validator, cx.name, prop];
    // Decorators are applied bottom-up: prepend to keep the items from top to bottom.
    _metaSet(cx, keys, [item, ...(_metaGet<unknown[]>(cx, keys) ?? [])]);
  };
}
