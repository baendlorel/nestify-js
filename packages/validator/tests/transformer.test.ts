import { describe, expect, it } from 'vitest';
import {
  Expose,
  IsArray,
  IsBooleanString,
  IsDate,
  IsEmail,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Max,
  Min,
  Transform,
  Type,
  ValidateIf,
  ValidateNested,
  ValidationError,
  compileValidator,
} from '../src/index.js';

class AddressDto {
  @IsString()
  city!: string;

  @IsOptional()
  @IsString()
  street?: string;
}

class TagDto {
  @IsString()
  @Length(1, 20)
  name!: string;
}

class UserDto {
  @IsUUID('4')
  id!: string;

  @IsEmail()
  email!: string;

  @IsInt()
  @Min(18)
  @Max(120)
  age!: number;

  @IsOptional()
  @IsArray()
  @Type(() => TagDto, { each: true })
  @ValidateNested({ each: true })
  tags?: TagDto[];

  @Type(() => AddressDto)
  @ValidateNested()
  address!: AddressDto;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(2, 50)
  name!: string;

  @Expose({ name: 'created_at' })
  @Type(() => Date)
  createdAt!: Date;

  @IsOptional()
  internalNote?: string;
}

const validUser = () => ({
  id: '550e8400-e29b-41d4-a716-446655440000',
  email: 'test@example.com',
  age: 20,
  name: '  alice  ',
  created_at: '2026-12-25T12:00:00Z',
  address: { city: 'Chengdu', street: 'Main St' },
  tags: [{ name: 'dev' }, { name: 'ts' }],
  internalNote: 'secret',
});

function expectValidationError(fn: () => unknown): ValidationError {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(ValidationError);
    return error as ValidationError;
  }
  throw new Error('Expected validation to fail');
}

describe('compileValidator', () => {
  it('converts and validates a plain object in place without creating a DTO instance', () => {
    const input = validUser();
    const user = compileValidator(UserDto)(input) as Record<string, unknown>;

    expect(user).toBe(input);
    expect(user.name).toBe('alice');
    expect(user.age).toBe(20);
    expect(user.createdAt).toBeInstanceOf(Date);
    expect((user.address as Record<string, unknown>).city).toBe('Chengdu');
    expect((user.address as Record<string, unknown>).street).toBe('Main St');
    expect((user.tags as Array<Record<string, unknown>>).map((tag) => tag.name)).toEqual(['dev', 'ts']);
    expect(user.internalNote).toBe('secret');
    expect('created_at' in user).toBe(false);
  });

  it('keeps extraneous fields untouched', () => {
    class AddressOnly {
      @IsString()
      city!: string;
    }
    const input = { city: 'Chengdu', extra: 1 };
    const result = compileValidator(AddressOnly)(input) as Record<string, unknown>;
    expect(result).toBe(input);
    expect(result.extra).toBe(1);
  });

  it('throws ValidationError on invalid fields', () => {
    const validate = compileValidator(UserDto);

    const error = expectValidationError(() => validate({ ...validUser(), email: 'not-an-email' }));
    expect(error.field).toBe('email');
    expect(error.message).toBe('email must be an email');

    const ageError = expectValidationError(() => validate({ ...validUser(), age: 17 }));
    expect(ageError.field).toBe('age');

    const nameError = expectValidationError(() => validate({ ...validUser(), name: ' a ' }));
    expect(nameError.field).toBe('name');
  });

  it('validates nested objects and arrays of objects', () => {
    const validate = compileValidator(UserDto);

    const addressError = expectValidationError(() => validate({ ...validUser(), address: { city: 123 } }));
    expect(addressError.field).toBe('city');

    const tagError = expectValidationError(() => validate({ ...validUser(), tags: [{ name: '' }] }));
    expect(tagError.field).toBe('name');
  });

  it('supports array input', () => {
    class CityDto {
      @IsString()
      city!: string;
    }
    const validate = compileValidator(CityDto);
    const list = [{ city: 'A' }, { city: 'B', street: 'S' }];
    const result = validate(list) as typeof list;
    expect(result).toBe(list);
    expect(result).toEqual([{ city: 'A' }, { city: 'B', street: 'S' }]);
  });

  it('supports @Expose with a fixed or function name', () => {
    class Sample {
      @Expose({ name: () => 'full_name' })
      @IsString()
      name!: string;
    }
    const validate = compileValidator(Sample);
    const input = { full_name: 'alice', extra: 1 };
    const result = validate(input) as Record<string, unknown>;
    expect(result.name).toBe('alice');
    expect(result.extra).toBe(1);
    expect('full_name' in result).toBe(false);
  });

  it('supports @ValidateIf and @IsBooleanString', () => {
    class Conditional {
      @IsString()
      kind!: string;

      @ValidateIf((value) => value !== undefined)
      @IsInt()
      @Min(1)
      count?: number;

      @IsBooleanString()
      enabled!: string;
    }
    const validate = compileValidator(Conditional);

    expect(() => validate({ kind: 'a', enabled: 'true' })).not.toThrow();
    expect(expectValidationError(() => validate({ kind: 'a', enabled: 'yes' })).field).toBe('enabled');
    expect(expectValidationError(() => validate({ kind: 'a', count: 0, enabled: 'false' })).field).toBe('count');

    class BooleanValue {
      @IsBooleanString()
      flag!: string;
    }
    expect(() => compileValidator(BooleanValue)({ flag: false })).toThrow(ValidationError);
  });

  it('supports @Type conversions and string conversions', () => {
    class Converted {
      @Type(() => Number)
      @IsInt()
      count!: number;

      @Type(() => Boolean)
      enabled!: boolean;
    }
    const validate = compileValidator(Converted);
    const result = validate({ count: '3', enabled: 'yes' }) as Record<string, unknown>;
    expect(result.count).toBe(3);
    expect(result.enabled).toBe(true);
    expect(expectValidationError(() => validate({ count: '3.5', enabled: 'yes' })).field).toBe('count');
  });

  it('applies @IsOptional default values', () => {
    class Defaults {
      @IsOptional(() => 'fallback')
      @IsString()
      value!: string;
    }
    const validate = compileValidator(Defaults);
    expect(validate({})).toEqual({ value: 'fallback' });
    expect(validate({ value: 'given' })).toEqual({ value: 'given' });
  });

  it('validates nested instances without converting them again', () => {
    class Item {
      @Expose({ name: 'item_name' })
      @Transform(({ value }) => `${value}!`)
      @IsString()
      name!: string;
    }
    class Wrapper {
      @Type(() => Item)
      @ValidateNested()
      item!: Item;
    }

    const result = compileValidator(Wrapper)({ item: { item_name: 'a' } }) as {
      item: { name: string; item_name?: string };
    };
    expect(result.item.name).toBe('a!');
  });

  it('honors @ValidateIf and @ValidateNested with and without each', () => {
    class Skipped {
      @ValidateIf(() => false)
      @ValidateNested()
      item!: unknown;
    }
    class Single {
      @ValidateNested()
      item!: unknown;
    }
    class Many {
      @ValidateNested({ each: true })
      items!: unknown;
    }

    const validateSkipped = compileValidator(Skipped);
    const validateSingle = compileValidator(Single);
    const validateMany = compileValidator(Many);

    const skippedInput = { item: 1 };
    expect(validateSkipped(skippedInput)).toEqual({ item: 1 });
    expect(expectValidationError(() => validateSingle({ item: [] })).message).toBe('item must be an object');
    for (const items of ['a', [null]]) {
      expect(expectValidationError(() => validateMany({ items })).message).toBe(
        'each value in items must be an object',
      );
    }
    expect(() => validateMany({ items: {} })).not.toThrow();
    expect(() => validateMany({})).not.toThrow();
  });

  it('cannot be tricked into skipping validation by special input keys', () => {
    class Sample {
      @IsInt()
      n!: number;
    }
    const validate = compileValidator(Sample);

    for (const json of ['{"n":"x","constructor":1}', '{"n":"x","__proto__":{}}']) {
      expect(expectValidationError(() => validate(JSON.parse(json))).field).toBe('n');
    }
    expect((validate(JSON.parse('{"n":1,"__proto__":{}}')) as { n: number }).n).toBe(1);
  });

  it('validates nested plain objects via @Type and rejects non-object nested values', () => {
    class Wrapper {
      @Type(() => AddressDto)
      @ValidateNested()
      item!: AddressDto;
    }
    const validate = compileValidator(Wrapper);

    expect(expectValidationError(() => validate({ item: 123 })).field).toBe('item');
    expect(expectValidationError(() => validate({ item: { city: 1 } })).field).toBe('city');
    const nested = validate({ item: { city: 'Chengdu' } }) as { item: Record<string, unknown> };
    expect(nested.item.city).toBe('Chengdu');
  });
});
