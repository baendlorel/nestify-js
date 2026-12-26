import { describe, expect, it } from 'vitest';
import {
  ArrayContains,
  ArrayMaxSize,
  ArrayMinSize,
  ArrayNotEmpty,
  ArrayNotContains,
  ArrayUnique,
  Equals,
  IsAlpha,
  IsAlphanumeric,
  IsArray,
  IsBoolean,
  IsBooleanString,
  IsDate,
  IsDateString,
  IsDefined,
  IsEmail,
  IsEmpty,
  IsEnum,
  IsIn,
  IsInt,
  IsJSON,
  IsLowercase,
  IsNegative,
  IsNotEmpty,
  IsNotEmptyObject,
  IsNotIn,
  IsNumber,
  IsNumberString,
  IsObject,
  IsOptional,
  IsPort,
  IsPositive,
  IsString,
  IsUppercase,
  IsUrl,
  IsUUID,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  NotEquals,
  Validate,
  validate,
  ValidationError,
  ValidateNested,
  type ValidationArguments,
} from '../src/index.js';

function validated<T extends object>(instance: T): T {
  validate(instance);
  return instance;
}

function expectValidationError(fn: () => object): ValidationError {
  try {
    validated(fn());
  } catch (error) {
    expect(error).toBeInstanceOf(ValidationError);
    return error as ValidationError;
  }
  throw new Error('Expected validation to fail');
}

describe('@nestify-js/validator decorators', () => {
  it('throws ValidationError with the field name by default', () => {
    class User {
      @Min(18)
      age: number = 12;
    }

    const error = expectValidationError(() => new User());
    expect(error.field).toBe('age');
    expect(error.message).toBe('age must be a number greater than or equal to 18');
  });

  it('supports custom @Validate logic and messages', () => {
    class Data {
      @Validate((v) => typeof v === 'string' && v.startsWith('ok-'))
      a: string = 'no';

      @Validate(
        (v) => {
          if (typeof v !== 'number') {
            throw new Error('must be a number');
          }
        },
        { message: 'custom failure' },
      )
      b: number = 1;
    }

    expect(expectValidationError(() => new Data()).message).toBe('a validation failed');

    class BadNumber {
      @Validate(
        () => {
          throw new Error('must be a number');
        },
        { message: 'custom failure' },
      )
      b = 1;
    }
    expect(expectValidationError(() => new BadNumber()).message).toBe('custom failure');

    class Good {
      @Validate((v) => typeof v === 'string')
      a = 'yes';
    }
    expect(validated(new Good()).a).toBe('yes');
  });

  it('validates numbers', () => {
    class Values {
      @IsNumber()
      n = 1;

      @IsInt()
      i = 2;

      @Min(1)
      @Max(10)
      range = 5;

      @IsPositive()
      pos = 1;

      @IsNegative()
      neg = -1;
    }
    expect(validated(new Values())).toBeInstanceOf(Values);

    class BadInt {
      @IsInt()
      n = 1.5;
    }
    expect(expectValidationError(() => new BadInt()).message).toBe('n must be an integer number');

    class BadNumber {
      @IsNumber()
      n = '1';
    }
    expect(expectValidationError(() => new BadNumber()).message).toBe('n must be a number');

    class BadMin {
      @Min(10)
      n = 9;
    }
    expect(expectValidationError(() => new BadMin()).field).toBe('n');

    class BadMax {
      @Max(10)
      n = 11;
    }
    expect(expectValidationError(() => new BadMax()).field).toBe('n');

    class BadPos {
      @IsPositive()
      n = 0;
    }
    expect(expectValidationError(() => new BadPos()).field).toBe('n');

    class BadNeg {
      @IsNegative()
      n = 0;
    }
    expect(expectValidationError(() => new BadNeg()).field).toBe('n');
  });

  it('rejects NaN and infinities for number validators', () => {
    class A {
      @IsNumber()
      n = NaN;
    }
    expect(expectValidationError(() => new A()).field).toBe('n');

    class B {
      @Min(0)
      n = NaN;
    }
    expect(expectValidationError(() => new B()).field).toBe('n');

    class C {
      @Max(0)
      n = Infinity;
    }
    expect(expectValidationError(() => new C()).field).toBe('n');
  });

  it('validates ports', () => {
    class A {
      @IsPort()
      port = 8080;
    }
    class B {
      @IsPort()
      port = '443';
    }
    class C {
      @IsPort()
      port = 70000;
    }
    class D {
      @IsPort()
      port = 'abc';
    }
    expect(validated(new A()).port).toBe(8080);
    expect(validated(new B()).port).toBe('443');
    expect(expectValidationError(() => new C()).field).toBe('port');
    expect(expectValidationError(() => new D()).field).toBe('port');
  });

  it('validates strings and lengths', () => {
    class A {
      @IsString()
      s = 'x';

      @Length(2, 4)
      l = 'abc';

      @MinLength(2)
      min = 'ab';

      @MaxLength(3)
      max = 'abc';

      @IsAlpha()
      alpha = 'abc';

      @IsAlphanumeric()
      alnum = 'abc123';

      @IsNumberString()
      numStr = '-12.5';

      @IsUppercase()
      upper = 'ABC';

      @IsLowercase()
      lower = 'abc';

      @IsJSON()
      json = '{"a":1}';
    }
    expect(validated(new A())).toBeInstanceOf(A);

    class BadString {
      @IsString()
      s = 1;
    }
    expect(expectValidationError(() => new BadString()).message).toBe('s must be a string');

    class BadLength {
      @Length(2, 4)
      s = 'a';
    }
    expect(expectValidationError(() => new BadLength()).field).toBe('s');

    class ExactLength {
      @Length(3)
      s = 'abc';
    }
    expect(validated(new ExactLength()).s).toBe('abc');

    class BadExactLength {
      @Length(3)
      s = 'abcd';
    }
    expect(expectValidationError(() => new BadExactLength()).field).toBe('s');

    class BadMinLength {
      @MinLength(2)
      s = 'a';
    }
    expect(expectValidationError(() => new BadMinLength()).field).toBe('s');

    class BadMaxLength {
      @MaxLength(2)
      s = 'abc';
    }
    expect(expectValidationError(() => new BadMaxLength()).field).toBe('s');

    class BadAlpha {
      @IsAlpha()
      s = 'ab1';
    }
    expect(expectValidationError(() => new BadAlpha()).field).toBe('s');

    class BadAlnum {
      @IsAlphanumeric()
      s = 'a-b';
    }
    expect(expectValidationError(() => new BadAlnum()).field).toBe('s');

    class BadNumberString {
      @IsNumberString()
      s = '1a';
    }
    expect(expectValidationError(() => new BadNumberString()).field).toBe('s');

    class BadUpper {
      @IsUppercase()
      s = 'Abc';
    }
    expect(expectValidationError(() => new BadUpper()).field).toBe('s');

    class BadLower {
      @IsLowercase()
      s = 'Abc';
    }
    expect(expectValidationError(() => new BadLower()).field).toBe('s');

    class BadJson {
      @IsJSON()
      s = '{bad';
    }
    expect(expectValidationError(() => new BadJson()).field).toBe('s');
  });

  it('validates booleans, email, url, uuid, and patterns', () => {
    class Good {
      @IsBoolean()
      flag = true;

      @IsEmail()
      email = 'test@example.com';

      @IsUrl()
      url = 'https://example.com/a?b=1';

      @IsUUID('4')
      id = '550e8400-e29b-41d4-a716-446655440000';

      @Matches(/^abc\d+$/)
      code = 'abc123';
    }
    expect(validated(new Good())).toBeInstanceOf(Good);

    class BadBool {
      @IsBoolean()
      flag = 1;
    }
    expect(expectValidationError(() => new BadBool()).field).toBe('flag');

    class BadEmail {
      @IsEmail()
      email = 'not-an-email';
    }
    expect(expectValidationError(() => new BadEmail()).message).toBe('email must be an email');

    class BadUrl {
      @IsUrl()
      url = 'not-a-url';
    }
    expect(expectValidationError(() => new BadUrl()).field).toBe('url');

    class BadUuid {
      @IsUUID('4')
      id = 'not-a-uuid';
    }
    expect(expectValidationError(() => new BadUuid()).field).toBe('id');

    class WrongVersionUuid {
      @IsUUID('4')
      id = '550e8400-e29b-11d4-a716-446655440000';
    }
    expect(expectValidationError(() => new WrongVersionUuid()).field).toBe('id');

    class BadMatches {
      @Matches(/^abc\d+$/)
      code = 'xyz';
    }
    expect(expectValidationError(() => new BadMatches()).field).toBe('code');
  });

  it('validates dates and date strings', () => {
    class Good {
      @IsDate()
      d = new Date();

      @IsDateString()
      ds = '2026-12-25T12:00:00Z';
    }
    expect(validated(new Good())).toBeInstanceOf(Good);

    class BadDate {
      @IsDate()
      d = new Date('invalid');
    }
    expect(expectValidationError(() => new BadDate()).field).toBe('d');

    class BadDateString {
      @IsDateString()
      ds = '12/25/2026';
    }
    expect(expectValidationError(() => new BadDateString()).field).toBe('ds');

    class BadCalendarDate {
      @IsDateString()
      ds = '2026-02-30';
    }
    expect(expectValidationError(() => new BadCalendarDate()).field).toBe('ds');

    class BadTime {
      @IsDateString()
      ds = '2026-12-25T25:00:00Z';
    }
    expect(expectValidationError(() => new BadTime()).field).toBe('ds');
  });

  it('validates inclusion and equality', () => {
    enum Color {
      Red = 'red',
      Blue = 'blue',
    }

    class Good {
      @IsIn(['a', 'b'])
      v = 'a';

      @IsNotIn(['a', 'b'])
      v2 = 'c';

      @IsEnum(Color)
      color = Color.Red;

      @Equals(3)
      eq = 3;

      @NotEquals(3)
      neq = 4;
    }
    expect(validated(new Good())).toBeInstanceOf(Good);

    class BadIn {
      @IsIn(['a', 'b'])
      v = 'c';
    }
    expect(expectValidationError(() => new BadIn()).field).toBe('v');

    class BadNotIn {
      @IsNotIn(['a', 'b'])
      v = 'a';
    }
    expect(expectValidationError(() => new BadNotIn()).field).toBe('v');

    class BadEnum {
      @IsEnum(Color)
      color = 'green';
    }
    expect(expectValidationError(() => new BadEnum()).field).toBe('color');

    class BadEquals {
      @Equals(3)
      eq = 4;
    }
    expect(expectValidationError(() => new BadEquals()).field).toBe('eq');

    class BadNotEquals {
      @NotEquals(3)
      neq = 3;
    }
    expect(expectValidationError(() => new BadNotEquals()).field).toBe('neq');
  });

  it('validates objects and arrays', () => {
    class Good {
      @IsObject()
      obj = { a: 1 };

      @IsNotEmptyObject()
      nonEmpty = { a: 1 };

      @IsArray()
      arr = [1, 2];

      @ArrayMinSize(2)
      @ArrayMaxSize(3)
      sized = [1, 2];

      @ArrayNotEmpty()
      nonEmptyArr = [1];

      @ArrayContains(1)
      contains = [1, 2];

      @ArrayNotContains(3)
      notContains = [1, 2];

      @ArrayUnique()
      unique = [1, 2];
    }
    expect(validated(new Good())).toBeInstanceOf(Good);

    class BadObj {
      @IsObject()
      obj = [] as unknown;
    }
    expect(expectValidationError(() => new BadObj()).field).toBe('obj');

    class BadEmptyObj {
      @IsNotEmptyObject()
      obj = {};
    }
    expect(expectValidationError(() => new BadEmptyObj()).field).toBe('obj');

    class BadArray {
      @IsArray()
      arr = {} as unknown;
    }
    expect(expectValidationError(() => new BadArray()).field).toBe('arr');

    class BadMinSize {
      @ArrayMinSize(2)
      arr = [1];
    }
    expect(expectValidationError(() => new BadMinSize()).field).toBe('arr');

    class BadMaxSize {
      @ArrayMaxSize(1)
      arr = [1, 2];
    }
    expect(expectValidationError(() => new BadMaxSize()).field).toBe('arr');

    class BadEmptyArray {
      @ArrayNotEmpty()
      arr: number[] = [];
    }
    expect(expectValidationError(() => new BadEmptyArray()).field).toBe('arr');

    class BadContains {
      @ArrayContains(3)
      arr = [1, 2];
    }
    expect(expectValidationError(() => new BadContains()).field).toBe('arr');

    class BadNotContains {
      @ArrayNotContains(2)
      arr = [1, 2];
    }
    expect(expectValidationError(() => new BadNotContains()).field).toBe('arr');

    class BadUnique {
      @ArrayUnique()
      arr = [1, 1];
    }
    expect(expectValidationError(() => new BadUnique()).field).toBe('arr');

    class UniqueById {
      @ArrayUnique((item: { id: number }) => item.id)
      arr = [{ id: 1 }, { id: 1 }];
    }
    expect(expectValidationError(() => new UniqueById()).field).toBe('arr');
  });

  it('validates defined, not empty, and empty', () => {
    class A {
      @IsDefined()
      defined = 1;

      @IsNotEmpty()
      notEmpty = 'x';

      @IsEmpty()
      empty = '';
    }
    expect(validated(new A())).toBeInstanceOf(A);

    class BadDefined {
      @IsDefined()
      value: unknown = undefined;
    }
    expect(expectValidationError(() => new BadDefined()).field).toBe('value');

    class BadNotEmpty {
      @IsNotEmpty()
      value = '';
    }
    expect(expectValidationError(() => new BadNotEmpty()).field).toBe('value');

    class BadEmpty {
      @IsEmpty()
      value = 'x';
    }
    expect(expectValidationError(() => new BadEmpty()).field).toBe('value');
  });

  it('accepts ValidationOptions in every decorator', () => {
    const o = { message: 'custom', context: 'ctx' };
    const failing = [
      [Validate(() => false, o), 1],
      [IsDefined(o), undefined],
      [IsNotEmpty(o), ''],
      [IsEmpty(o), 'x'],
      [IsBoolean(o), 1],
      [IsNumber(o), '1'],
      [IsInt(o), 1.5],
      [Min(1, o), 0],
      [Max(1, o), 2],
      [IsPositive(o), 0],
      [IsNegative(o), 0],
      [IsPort(o), -1],
      [IsString(o), 1],
      [Length(2, 3, o), 'a'],
      [MinLength(2, o), 'a'],
      [MaxLength(1, o), 'ab'],
      [IsEmail(o), 'a'],
      [IsUrl(o), 'a'],
      [IsUUID('4', o), 'a'],
      [Matches(/a/, undefined, o), 'b'],
      [IsAlpha(o), '1'],
      [IsAlphanumeric(o), '-'],
      [IsNumberString(o), 'a'],
      [IsUppercase(o), 'a'],
      [IsLowercase(o), 'A'],
      [IsJSON(o), '{'],
      [IsBooleanString(o), 'yes'],
      [IsDate(o), 'a'],
      [IsDateString(o), 'a'],
      [IsIn([1], o), 2],
      [IsNotIn([1], o), 1],
      [IsEnum({ A: 'a' }, o), 'b'],
      [Equals(1, o), 2],
      [NotEquals(1, o), 1],
      [IsObject(o), 1],
      [IsNotEmptyObject(o), {}],
      [ValidateNested(o), 1],
      [IsArray(o), 1],
      [ArrayMinSize(1, o), []],
      [ArrayMaxSize(0, o), [1]],
      [ArrayNotEmpty(o), []],
      [ArrayContains(1, o), []],
      [ArrayNotContains(1, o), [1]],
      [ArrayUnique(undefined, o), [1, 1]],
    ] as const;

    for (const [decorator, input] of failing) {
      class Dto {
        @decorator
        value: unknown = input;
      }
      const error = expectValidationError(() => new Dto());
      expect([error.message, error.context]).toEqual(['custom', 'ctx']);
    }
  });

  it('substitutes placeholders and passes arguments to message functions', () => {
    class Placeholders {
      @Min(10, { message: '$target.$property=$value must be at least $constraint1' })
      age = 3;
    }
    expect(expectValidationError(() => new Placeholders()).message).toBe('Placeholders.age=3 must be at least 10');

    let received: ValidationArguments | undefined;
    class FromFunction {
      @IsIn(['a', 'b'], {
        message: (args) => {
          received = args;
          return 'one of $constraint1';
        },
      })
      v = 'c';
    }
    expect(expectValidationError(() => new FromFunction()).message).toBe('one of a, b');
    expect(received).toMatchObject({ value: 'c', property: 'v', targetName: 'FromFunction', constraints: [['a', 'b']] });
    expect(received!.object).toBeInstanceOf(FromFunction);
  });

  it('checks the items of arrays, sets and maps with each, and other values themselves', () => {
    class Tags {
      @IsString({ each: true })
      tags: unknown;
    }
    const tagsOf = (tags: unknown) => Object.assign(new Tags(), { tags });

    for (const tags of [['a'], new Set(['a']), new Map([[1, 'a']]), 'a', []]) {
      expect(() => validate(tagsOf(tags))).not.toThrow();
    }
    for (const tags of [['a', 1], new Set([1]), new Map([['a', 1]]), 1]) {
      expect(expectValidationError(() => tagsOf(tags)).message).toBe('each value in tags must be a string');
    }
  });

  it('skips validation for optional nullish values regardless of decorator order', () => {
    class OptionalFirst {
      @IsOptional()
      @Min(10)
      a?: number;
    }
    expect(validated(new OptionalFirst()).a).toBeUndefined();

    class OptionalLast {
      @Min(10)
      @IsOptional()
      a?: number;
    }
    expect(validated(new OptionalLast()).a).toBeUndefined();

    class OptionalWithNull {
      @IsOptional()
      @Min(10)
      a: number | null = null;
    }
    expect(validated(new OptionalWithNull()).a).toBeNull();

    class OptionalButInvalid {
      @IsOptional()
      @Min(10)
      a = 5;
    }
    expect(expectValidationError(() => new OptionalButInvalid()).field).toBe('a');
  });

  it('only validates on demand, checking stacked validators from top to bottom', () => {
    class A {
      @Min(10)
      @Max(1)
      value = 5;
    }

    expect(() => new A()).not.toThrow();
    expect(expectValidationError(() => new A()).message).toBe('value must be a number greater than or equal to 10');
  });

  it('rejects invalid decorator options eagerly', () => {
    expect(() => Min('1' as unknown as number)).toThrow('Min decorator requires a number');
    expect(() => Max(NaN)).toThrow('Max decorator requires a number');
    expect(() => MinLength(-1)).toThrow('MinLength decorator requires a non-negative integer');
    expect(() => Length(3, 2)).toThrow('Length decorator max must be greater than or equal to min');
    expect(() => Validate(null as unknown as () => boolean)).toThrow('Validate decorator requires a function');
    expect(() => IsIn('a' as unknown as string[])).toThrow('IsIn decorator requires an array of values');
    expect(() => IsEnum(null as unknown as object)).toThrow('IsEnum decorator requires an enum object');
    expect(() => Matches(123 as unknown as RegExp)).toThrow('Matches decorator requires a RegExp or string pattern');
  });
});
