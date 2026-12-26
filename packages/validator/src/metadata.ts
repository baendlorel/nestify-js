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

export interface FieldMeta {
  optional?: boolean;
  validateIf?: (value: unknown) => boolean;
  type?: () => unknown;
  typeEach?: boolean;
  transform?: TransformFn;
  transformOptions?: TransformOptions;
  expose?: boolean;
  exposeName?: string | ((obj: any) => string);
  exclude?: boolean;
}

const FIELD_META = Symbol('nestify-validator:field-meta');

/**
 * The symbol used by the stage-3 decorator metadata proposal to store class metadata.
 * Matches `sym.metadata` in `@nestify-js/shared` without requiring a runtime dependency.
 */
export const SYMBOL_METADATA: symbol = (Symbol as { metadata?: symbol }).metadata ?? Symbol.for('Symbol.metadata');

export function getClassMetadata(cls: unknown): object | undefined {
  return (cls as any)?.[SYMBOL_METADATA] ?? undefined;
}

/**
 * Field metadata of a class (inherited fields included), looked up by its decorator metadata.
 */
export function getFieldMetas(metadata: object | undefined): Map<PropertyKey, FieldMeta> {
  return (metadata as any)?.[FIELD_META] ?? new Map();
}

/**
 * Merge a patch into the field metadata stored on `context.metadata`.
 * Safe to call from multiple decorators on the same field; properties accumulate.
 */
export function updateFieldMeta(metadata: object, name: PropertyKey, patch: FieldMeta) {
  if (!Object.hasOwn(metadata, FIELD_META)) {
    // Start from a copy of the parent class fields, which are complete at this point.
    Object.defineProperty(metadata, FIELD_META, { value: new Map(getFieldMetas(metadata)) });
  }
  const metas = getFieldMetas(metadata);
  metas.set(name, { ...metas.get(name), ...patch });
}

/** Build a field decorator that only records metadata. */
export function fieldMeta(patch: FieldMeta) {
  return (_: undefined, cx: ClassFieldDecoratorContext) => updateFieldMeta(cx.metadata as object, cx.name, patch);
}
