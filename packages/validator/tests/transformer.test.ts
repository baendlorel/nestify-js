import { describe, expect, it } from 'vitest';
import {
  Exclude,
  Expose,
  IsArray,
  IsBooleanString,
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
  instanceToPlain,
  plainToInstance,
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

  @Exclude()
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

describe('plainToInstance / instanceToPlain', () => {
  it('converts plain objects, runs @Type / @Transform, and validates with decorators', () => {
    const user = plainToInstance(UserDto, validUser());

    expect(user).toBeInstanceOf(UserDto);
    expect(user.name).toBe('alice');
    expect(user.age).toBe(20);
    expect(user.createdAt).toBeInstanceOf(Date);
    expect(user.address).toBeInstanceOf(AddressDto);
    expect(user.address.city).toBe('Chengdu');
    expect(user.tags?.[0]).toBeInstanceOf(TagDto);
    expect(user.tags?.map((tag) => tag.name)).toEqual(['dev', 'ts']);
    expect(user.internalNote).toBe('secret');
  });

  it('throws ValidationError on invalid fields', () => {
    const error = expectValidationError(() => plainToInstance(UserDto, { ...validUser(), email: 'not-an-email' }));
    expect(error.field).toBe('email');
    expect(error.message).toBe('email must be an email');

    const ageError = expectValidationError(() => plainToInstance(UserDto, { ...validUser(), age: 17 }));
    expect(ageError.field).toBe('age');

    const nameError = expectValidationError(() => plainToInstance(UserDto, { ...validUser(), name: ' a ' }));
    expect(nameError.field).toBe('name');
  });

  it('validates nested DTOs and arrays of DTOs', () => {
    const addressError = expectValidationError(() =>
      plainToInstance(UserDto, { ...validUser(), address: { city: 123 } }),
    );
    expect(addressError.field).toBe('city');

    const tagError = expectValidationError(() =>
      plainToInstance(UserDto, { ...validUser(), tags: [{ name: '' }] }),
    );
    expect(tagError.field).toBe('name');
  });

  it('supports array input', () => {
    const list = plainToInstance(AddressDto, [{ city: 'A' }, { city: 'B', street: 'S' }]);
    expect(list).toHaveLength(2);
    expect(list.every((item) => item instanceof AddressDto)).toBe(true);
  });

  it('keeps extraneous fields by default and drops them when requested', () => {
    const instance = plainToInstance(AddressDto, { city: 'Chengdu', extra: 1 });
    expect((instance as unknown as Record<string, unknown>).extra).toBe(1);
  });

  it('converts instances back to plain objects and respects @Expose / @Exclude', () => {
    const user = plainToInstance(UserDto, validUser());
    const plain = instanceToPlain(user) as Record<string, unknown>;

    expect(plain).toMatchObject({
      id: '550e8400-e29b-41d4-a716-446655440000',
      email: 'test@example.com',
      age: 20,
      name: 'alice',
      address: { city: 'Chengdu', street: 'Main St' },
      tags: [{ name: 'dev' }, { name: 'ts' }],
    });
    expect(plain.created_at).toBeInstanceOf(Date);
    expect(plain.createdAt).toBeUndefined();
    expect(plain.internalNote).toBeUndefined();
  });

  it('supports @Transform direction and groups', () => {
    class Sample {
      @Transform(({ value }) => `${value}!`, { groups: ['admin'] })
      @IsString()
      name!: string;

      @Transform(({ value }) => `${value}?`, { toPlainOnly: true })
      @IsString()
      title!: string;
    }

    const plain = plainToInstance(Sample, { name: 'a', title: 't' });
    expect(plain.name).toBe('a');
    expect(plain.title).toBe('t');

    const grouped = plainToInstance(Sample, { name: 'a', title: 't' }, { groups: ['admin'] });
    expect(grouped.name).toBe('a!');

    const back = instanceToPlain(grouped) as Record<string, unknown>;
    expect(back.title).toBe('t?');
  });

  it('supports @Expose with a function name and excludeExtraneousValues', () => {
    class Sample {
      @Expose({ name: () => 'full_name' })
      @IsString()
      name!: string;
    }

    const instance = plainToInstance(Sample, { full_name: 'alice', extra: 1 }, { excludeExtraneousValues: true });
    expect(instance.name).toBe('alice');
    expect((instance as unknown as Record<string, unknown>).extra).toBeUndefined();

    const back = instanceToPlain(instance) as Record<string, unknown>;
    expect(back.full_name).toBe('alice');
    expect(back.name).toBeUndefined();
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

    expect(() => plainToInstance(Conditional, { kind: 'a', enabled: 'true' })).not.toThrow();
    expect(expectValidationError(() => plainToInstance(Conditional, { kind: 'a', enabled: 'yes' })).field).toBe(
      'enabled',
    );
    expect(
      expectValidationError(() => plainToInstance(Conditional, { kind: 'a', count: 0, enabled: 'false' })).field,
    ).toBe('count');

    class BooleanValue {
      @IsBooleanString()
      flag!: string;
    }
    expect(() => plainToInstance(BooleanValue, { flag: false })).toThrow(ValidationError);
  });

  it('supports the 4th parameter of @Type as an options object and string conversions', () => {
    class Converted {
      @Type(() => Number)
      @IsInt()
      count!: number;

      @Type(() => Boolean)
      enabled!: boolean;
    }

    const instance = plainToInstance(Converted, { count: '3', enabled: 'yes' });
    expect(instance.count).toBe(3);
    expect(instance.enabled).toBe(true);
    expect(expectValidationError(() => plainToInstance(Converted, { count: '3.5', enabled: 'yes' })).field).toBe(
      'count',
    );
  });

  it('never leaks @Exclude fields through repeated or circular references', () => {
    class Account {
      @Exclude()
      password = 'secret';

      self?: Account;
    }

    const account = new Account();
    expect(instanceToPlain([account, account])).toEqual([{}, {}]);
    expect(instanceToPlain(Object.assign(Object.create(null), { a: 1 }))).toEqual({ a: 1 });

    account.self = account;
    const plain = instanceToPlain(account) as Record<string, unknown>;
    expect(plain.self).toBe(plain);
    expect(plain.password).toBeUndefined();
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

    expect(plainToInstance(Wrapper, { item: { item_name: 'a' } }).item.name).toBe('a!');
  });

  it('honors @ValidateIf and rejects array / non-array mismatches in @ValidateNested', () => {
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

    expect(plainToInstance(Skipped, { item: 1 }).item).toBe(1);
    expect(expectValidationError(() => plainToInstance(Single, { item: [] })).message).toBe('item must be an object');
    expect(expectValidationError(() => plainToInstance(Many, { items: 'a' })).message).toBe('items must be an array');
  });

  it('inherits parent validators without leaking child fields into the parent', () => {
    class Parent {
      @IsInt()
      id!: number;
    }
    class Child extends Parent {
      @IsString()
      name!: string;
    }

    expect(expectValidationError(() => plainToInstance(Child, { id: 'x', name: 'a' })).field).toBe('id');
    expect(expectValidationError(() => plainToInstance(Child, { id: 1, name: 2 })).field).toBe('name');
    expect(() => plainToInstance(Parent, { id: 1, name: 2 })).not.toThrow();
  });

  it('cannot be tricked into skipping validation by special input keys', () => {
    class Sample {
      @IsInt()
      n!: number;
    }

    for (const json of ['{"n":"x","constructor":1}', '{"n":"x","__proto__":{}}']) {
      expect(expectValidationError(() => plainToInstance(Sample, JSON.parse(json))).field).toBe('n');
    }
    expect(plainToInstance(Sample, JSON.parse('{"n":1,"__proto__":{}}'))).toBeInstanceOf(Sample);
  });

  it('validates a class instance copy and rejects non-object nested values', () => {
    class Wrapper {
      @ValidateNested()
      item!: AddressDto;
    }

    expect(expectValidationError(() => plainToInstance(Wrapper, { item: 123 })).field).toBe('item');

    const dto = plainToInstance(AddressDto, { city: 'Chengdu' });
    (dto as unknown as Record<string, unknown>).city = 1;
    expect(expectValidationError(() => plainToInstance(Wrapper, { item: dto })).field).toBe('city');
  });
});
