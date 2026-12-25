/**
 * A custom validation decorator.
 */
export function Validate(fn: (value: unknown) => boolean) {
  return function (_: undefined, _cx: ClassFieldDecoratorContext) {
    return (v: unknown) => {
      if (!fn(v)) {
        throw new Error('Validation failed');
      }
      return v;
    };
  };
}

export function Max(n: number) {
  return function (_: undefined, cx: ClassFieldDecoratorContext) {};
}
