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
  validated?: boolean;
  optional?: boolean;
  validateNested?: boolean;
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
export const SYMBOL_METADATA: symbol =
  (Symbol as { metadata?: symbol }).metadata ?? Symbol.for('Symbol.metadata');

type MetaStore = Map<PropertyKey, FieldMeta>;

function hasOwnMetadata(metadata: object): boolean {
  return Object.prototype.hasOwnProperty.call(metadata, FIELD_META);
}

function ownStore(metadata: object): MetaStore | undefined {
  return hasOwnMetadata(metadata) ? (metadata as any)[FIELD_META] : undefined;
}

function ensureStore(metadata: object): MetaStore {
  let store = ownStore(metadata);
  if (!store) {
    store = new Map();
    Object.defineProperty(metadata, FIELD_META, {
      value: store,
      enumerable: false,
      configurable: true,
      writable: true,
    });
  }
  return store;
}

/**
 * Merge a patch into the field metadata stored on `context.metadata`.
 * Safe to call from multiple decorators on the same field; properties accumulate.
 */
export function updateFieldMeta(metadata: object, name: PropertyKey, patch: Partial<FieldMeta>) {
  const store = ensureStore(metadata);
  const current = store.get(name) ?? {};
  store.set(name, { ...current, ...patch });
}

export function getClassMetadata(cls: unknown): object | undefined {
  if (typeof cls !== 'function') {
    return undefined;
  }
  const metadata = (cls as any)[SYMBOL_METADATA];
  return typeof metadata === 'object' && metadata !== null ? metadata : undefined;
}

function collectMerged(metadata: object | undefined): Map<PropertyKey, FieldMeta> {
  const result = new Map<PropertyKey, FieldMeta>();
  if (!metadata) {
    return result;
  }
  const chain: object[] = [];
  let current: object | null = metadata;
  while (current) {
    chain.push(current);
    current = Object.getPrototypeOf(current) as object | null;
  }
  for (let i = chain.length - 1; i >= 0; i--) {
    const store = ownStore(chain[i]);
    if (!store) {
      continue;
    }
    for (const [key, meta] of store) {
      result.set(key, { ...result.get(key), ...meta });
    }
  }
  return result;
}

/**
 * Get merged field metadata for all fields (including inherited ones) of a class.
 */
export function getFieldMetas(cls: unknown): Map<PropertyKey, FieldMeta> {
  return collectMerged(getClassMetadata(cls));
}

/**
 * Get merged field metadata for one field from a decorator `context.metadata`.
 */
export function getFieldMetaFor(metadata: object | undefined, name: PropertyKey): FieldMeta | undefined {
  if (!metadata) {
    return undefined;
  }
  return collectMerged(metadata).get(name);
}
