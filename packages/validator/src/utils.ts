export const isNil = (value: unknown): value is null | undefined => value === undefined || value === null;

/** A non-null, non-array object. */
export const isRecord = (value: unknown): value is Record<PropertyKey, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
