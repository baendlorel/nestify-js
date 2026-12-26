import { metaGetByContext, metaSet, sym } from '@nestify-js/shared';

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

/** One entry of the condition array of a field. */
export interface Condition {
  /** Returns an error message on failure, or `undefined` when the value is valid. */
  check?: (value: unknown, name: string) => string | undefined;
  /** Skip the field when its value is `null` or `undefined`. */
  optional?: boolean;
  /** Skip the field when this returns a falsy value. */
  when?: (value: unknown) => boolean;
}

/** Conversion options of a field. */
export interface FieldMeta {
  type?: () => unknown;
  typeEach?: boolean;
  transform?: TransformFn;
  transformOptions?: TransformOptions;
  expose?: boolean;
  exposeName?: string | ((obj: any) => string);
  exclude?: boolean;
}

/** Build a field decorator registering a validation condition. */
export function addCondition(condition: Condition) {
  return <This, Value>(_: undefined, cx: ClassFieldDecoratorContext<This, Value>): void => {
    const keys = [sym.validator, cx.name];
    const existing = metaGetByContext<Condition[]>(cx, keys) ?? [];
    // Decorators are applied bottom-up: prepend to check them from top to bottom.
    metaSet(cx, keys, [condition, ...existing]);
  };
}

/** Build a field decorator registering conversion options. */
export function fieldMeta(patch: FieldMeta) {
  return (_: undefined, cx: ClassFieldDecoratorContext) => {
    const keys = [sym.transformer, cx.name];
    metaSet(cx, keys, { ...metaGetByContext<FieldMeta>(cx, keys), ...patch });
  };
}
