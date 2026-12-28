/**
 * Performance comparison between `@nestify-js/validator` and `zod` (v4).
 *
 * Run with:
 *   pnpm vitest run packages/validator/tests/performance.test.ts
 *
 * The test does two things:
 * 1. Checks that both implementations agree on pass/fail for every input and
 *    prints the error message produced by each one (so the error path is covered).
 * 2. Benchmarks the passing and failing paths and prints a table with ops/sec,
 *    ns/op and the speed ratio (`ours / zod`, > 1 means ours is faster).
 *
 * Notes on fairness:
 * - `validate` mode validates a pre-built class instance against the same object
 *   repeatedly. Zod `safeParse` validates the input and allocates an output object.
 *   This mode therefore favors us on allocation, but it is the closest match to
 *   how `validate(instance)` is actually used.
 * - `compileValidator` mode converts + validates a plain object in place (like a request body).
 *   This is directly comparable with `schema.safeParse(plain)`.
 * - For failing inputs, both benchmarks read the final error message: ours catches
 *   `ValidationError` and reads `.message`; zod reads `result.error.message`
 *   (zod reports *all* issues by default, while ours fails fast on the first one).
 */
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  ArrayUnique,
  Equals,
  IsArray,
  IsBoolean,
  IsDate,
  IsDateString,
  IsEmail,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  IsUrl,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  Transform,
  Type,
  Validate,
  ValidateIf,
  ValidateNested,
  ValidationError,
  compileValidator,
  validate,
} from '../src/index.js';

// ---------------------------------------------------------------------------
// Scenario definition
// ---------------------------------------------------------------------------

type ScenarioMode = 'validate' | 'compileValidator';

interface InputCase {
  label: string;
  input: unknown;
}

interface Scenario {
  name: string;
  mode: ScenarioMode;
  /** Class carrying the decorators. */
  Dto: new () => object;
  /** Equivalent zod schema. */
  schema: z.ZodType;
  cases: InputCase[];
}

function buildScenarios(): Scenario[] {
  // 1. One string field with length bounds.
  class StringDto {
    @IsString()
    @Length(2, 50)
    name!: string;
  }

  // 2. One number field with int + min + max.
  class NumberDto {
    @IsInt()
    @Min(18)
    @Max(120)
    age!: number;
  }

  // 3. A typical flat user DTO (validated on a pre-built instance).
  class UserDto {
    @IsUUID()
    id!: string;

    @IsEmail()
    email!: string;

    @IsInt()
    @Min(18)
    @Max(120)
    age!: number;

    @IsString()
    @Length(2, 50)
    name!: string;

    @IsOptional()
    @IsString()
    @MaxLength(30)
    nickname?: string;

    @IsBoolean()
    active!: boolean;
  }

  // 4. Nested DTO + array of nested DTOs via @Type / @ValidateNested.
  class AddressDto {
    @IsString()
    @Length(1, 50)
    city!: string;

    @IsOptional()
    @IsString()
    @Matches(/^\d{5}$/)
    zip?: string;
  }

  class TagDto {
    @IsString()
    @Length(1, 20)
    name!: string;
  }

  class ProfileDto {
    @Type(() => AddressDto)
    @ValidateNested()
    address!: AddressDto;

    @IsArray()
    @Type(() => TagDto, { each: true })
    @ValidateNested({ each: true })
    tags!: TagDto[];
  }

  // 5. `each: true` over a 100-element array.
  class EachArrayDto {
    @IsString({ each: true })
    tags!: string[];
  }

  // 6. `@ArrayUnique()` over a 100-element array.
  class UniqueArrayDto {
    @ArrayUnique()
    ids!: string[];
  }

  // 7. Enum + exact equality.
  enum Color {
    Red = 'red',
    Blue = 'blue',
  }

  class EnumDto {
    @IsEnum(Color)
    color!: string;

    @Equals(3)
    version!: number;
  }

  // 8. String formats (email + UUID + URL).
  class FormatsDto {
    @IsEmail()
    email!: string;

    @IsUUID()
    id!: string;

    @IsUrl()
    url!: string;
  }

  // 9. Date string + Date instance.
  class DateDto {
    @IsDateString()
    createdAt!: string;

    @IsDate()
    updatedAt!: Date;
  }

  // 10. Conditional validation + optional field.
  class ConditionalDto {
    @IsString()
    kind!: string;

    @ValidateIf((value) => value !== undefined)
    @IsInt()
    @Min(1)
    count?: number;

    @IsOptional()
    @IsString()
    note?: string;
  }

  // 11. Custom message with class-validator style placeholders.
  class ScoreDto {
    @Min(10, { message: '$target.$property=$value must be >= $constraint1' })
    score!: number;
  }

  // 12. Custom @Validate logic.
  class RefineDto {
    @Validate((value) => typeof value === 'string' && value.startsWith('ok-'), {
      message: 'code validation failed',
    })
    code!: string;
  }

  // 13. @Transform + @Type conversion via compileValidator.
  class TransformDto {
    @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
    @IsString()
    @Length(2, 50)
    name!: string;

    @Type(() => Date)
    @IsDate()
    createdAt!: Date;
  }

  const longStrings = (length: number, mutate?: (items: string[]) => void) => {
    const items = Array.from({ length }, (_, i) => `item-${i}`);
    mutate?.(items);
    return items;
  };

  const validUser = {
    id: '550e8400-e29b-41d4-a716-446655440000',
    email: 'test@example.com',
    age: 20,
    name: 'alice',
    nickname: 'ali',
    active: true,
  };

  const validProfile = {
    address: { city: 'Chengdu', zip: '61000' },
    tags: [{ name: 'dev' }, { name: 'ts' }],
  };

  return [
    {
      name: 'string-field',
      mode: 'validate',
      Dto: StringDto,
      schema: z.object({ name: z.string().min(2).max(50) }),
      cases: [
        { label: 'valid', input: { name: 'alice' } },
        { label: 'too short', input: { name: 'a' } },
        { label: 'wrong type', input: { name: 123 } },
        { label: 'missing', input: {} },
      ],
    },
    {
      name: 'number-range',
      mode: 'validate',
      Dto: NumberDto,
      schema: z.object({ age: z.int().min(18).max(120) }),
      cases: [
        { label: 'valid', input: { age: 30 } },
        { label: 'below min', input: { age: 12 } },
        { label: 'float', input: { age: 20.5 } },
        { label: 'string number', input: { age: '30' } },
      ],
    },
    {
      name: 'typical-user (validate)',
      mode: 'validate',
      Dto: UserDto,
      schema: z.object({
        id: z.uuid(),
        email: z.email(),
        age: z.int().min(18).max(120),
        name: z.string().min(2).max(50),
        nickname: z.string().max(30).nullish(),
        active: z.boolean(),
      }),
      cases: [
        { label: 'valid', input: validUser },
        { label: 'valid without optional', input: { ...validUser, nickname: undefined } },
        { label: 'invalid email', input: { ...validUser, email: 'not-an-email' } },
        { label: 'invalid age', input: { ...validUser, age: 17 } },
        { label: 'invalid nickname', input: { ...validUser, nickname: 'x'.repeat(31) } },
      ],
    },
    {
      name: 'typical-user (compileValidator)',
      mode: 'compileValidator',
      Dto: UserDto,
      schema: z.object({
        id: z.uuid(),
        email: z.email(),
        age: z.int().min(18).max(120),
        name: z.string().min(2).max(50),
        nickname: z.string().max(30).nullish(),
        active: z.boolean(),
      }),
      cases: [
        { label: 'valid', input: validUser },
        { label: 'valid without optional', input: { ...validUser, nickname: undefined } },
        { label: 'invalid email', input: { ...validUser, email: 'not-an-email' } },
        { label: 'invalid age', input: { ...validUser, age: 17 } },
      ],
    },
    {
      name: 'nested + array (compileValidator)',
      mode: 'compileValidator',
      Dto: ProfileDto,
      schema: z.object({
        address: z.object({
          city: z.string().min(1).max(50),
          zip: z.string().regex(/^\d{5}$/).nullish(),
        }),
        tags: z.array(z.object({ name: z.string().min(1).max(20) })),
      }),
      cases: [
        { label: 'valid', input: validProfile },
        { label: 'valid without zip', input: { ...validProfile, address: { city: 'Chengdu' } } },
        { label: 'invalid nested city', input: { ...validProfile, address: { city: '' } } },
        { label: 'invalid tag', input: { ...validProfile, tags: [{ name: 'dev' }, { name: '' }] } },
      ],
    },
    {
      name: 'array each (100 items)',
      mode: 'validate',
      Dto: EachArrayDto,
      schema: z.object({ tags: z.array(z.string()) }),
      cases: [
        { label: 'valid 100', input: { tags: longStrings(100) } },
        { label: 'invalid last item', input: { tags: [...longStrings(99), 42] } },
        { label: 'empty array', input: { tags: [] } },
      ],
    },
    {
      name: 'array unique (100 items)',
      mode: 'validate',
      Dto: UniqueArrayDto,
      schema: z.object({
        ids: z
          .array(z.string())
          .refine((items) => new Set(items).size === items.length, { message: 'must contain unique values' }),
      }),
      cases: [
        { label: 'valid 100 unique', input: { ids: longStrings(100) } },
        { label: 'duplicate last', input: { ids: longStrings(100, (items) => (items[99] = 'item-0')) } },
      ],
    },
    {
      name: 'enum + equals',
      mode: 'validate',
      Dto: EnumDto,
      schema: z.object({ color: z.enum(['red', 'blue']), version: z.literal(3) }),
      cases: [
        { label: 'valid', input: { color: 'red', version: 3 } },
        { label: 'invalid enum', input: { color: 'green', version: 3 } },
        { label: 'invalid equals', input: { color: 'blue', version: 4 } },
      ],
    },
    {
      name: 'formats: email+uuid+url',
      mode: 'validate',
      Dto: FormatsDto,
      schema: z.object({ email: z.email(), id: z.uuid(), url: z.url() }),
      cases: [
        {
          label: 'valid',
          input: {
            email: 'test@example.com',
            id: '550e8400-e29b-41d4-a716-446655440000',
            url: 'https://example.com/a?b=1',
          },
        },
        {
          label: 'invalid email',
          input: {
            email: 'not-an-email',
            id: '550e8400-e29b-41d4-a716-446655440000',
            url: 'https://example.com/a?b=1',
          },
        },
        {
          label: 'invalid uuid',
          input: {
            email: 'test@example.com',
            id: 'not-a-uuid',
            url: 'https://example.com/a?b=1',
          },
        },
        {
          label: 'invalid url',
          input: {
            email: 'test@example.com',
            id: '550e8400-e29b-41d4-a716-446655440000',
            url: 'not-a-url',
          },
        },
      ],
    },
    {
      name: 'date',
      mode: 'validate',
      Dto: DateDto,
      schema: z.object({ createdAt: z.iso.datetime(), updatedAt: z.date() }),
      cases: [
        {
          label: 'valid',
          input: { createdAt: '2026-12-25T12:00:00Z', updatedAt: new Date('2026-12-25T12:00:00Z') },
        },
        {
          label: 'invalid date string',
          input: { createdAt: '12/25/2026', updatedAt: new Date('2026-12-25T12:00:00Z') },
        },
        {
          label: 'invalid calendar date',
          input: { createdAt: '2026-02-30', updatedAt: new Date('2026-12-25T12:00:00Z') },
        },
        {
          label: 'invalid Date object',
          input: { createdAt: '2026-12-25T12:00:00Z', updatedAt: new Date('invalid') },
        },
      ],
    },
    {
      name: 'conditional + optional',
      mode: 'validate',
      Dto: ConditionalDto,
      schema: z.object({
        kind: z.string(),
        count: z.int().min(1).optional(),
        note: z.string().nullish(),
      }),
      cases: [
        { label: 'valid minimal', input: { kind: 'a' } },
        { label: 'valid full', input: { kind: 'a', count: 5, note: 'hi' } },
        { label: 'invalid count', input: { kind: 'a', count: 0 } },
        { label: 'invalid note', input: { kind: 'a', note: 123 } },
        { label: 'invalid kind', input: { kind: 123 } },
      ],
    },
    {
      name: 'custom message + placeholders',
      mode: 'validate',
      Dto: ScoreDto,
      schema: z.object({
        score: z.number().min(10, {
          error: (issue) => `ScoreDto.score=${String(issue.input)} must be >= 10`,
        }),
      }),
      cases: [
        { label: 'valid', input: { score: 42 } },
        { label: 'below min', input: { score: 3 } },
        { label: 'wrong type', input: { score: 'abc' } },
      ],
    },
    {
      name: 'custom Validate / refine',
      mode: 'validate',
      Dto: RefineDto,
      schema: z.object({
        code: z.string().refine((value) => value.startsWith('ok-'), { message: 'code validation failed' }),
      }),
      cases: [
        { label: 'valid', input: { code: 'ok-1' } },
        { label: 'invalid prefix', input: { code: 'no' } },
        { label: 'wrong type', input: { code: 1 } },
      ],
    },
    {
      name: 'transform + type (compileValidator)',
      mode: 'compileValidator',
      Dto: TransformDto,
      schema: z.object({
        name: z.string().trim().min(2).max(50),
        createdAt: z.iso.datetime().transform((value) => new Date(value)),
      }),
      cases: [
        { label: 'valid padded', input: { name: '  alice  ', createdAt: '2026-12-25T12:00:00Z' } },
        { label: 'invalid after trim', input: { name: ' a ', createdAt: '2026-12-25T12:00:00Z' } },
        { label: 'invalid date', input: { name: 'alice', createdAt: 'not-a-date' } },
      ],
    },
  ];
}

// ---------------------------------------------------------------------------
// Runners (correctness + error message)
// ---------------------------------------------------------------------------

interface Outcome {
  ok: boolean;
  message?: string;
}

function cloneInput(input: unknown): unknown {
  return typeof input === 'object' && input !== null ? structuredClone(input) : input;
}

function runOurs(scenario: Scenario, input: unknown): Outcome {
  try {
    if (scenario.mode === 'validate') {
      const instance = Object.assign(new scenario.Dto(), input as object);
      validate(instance);
    } else {
      // Convert/validate a fresh copy so the benchmark does not repeatedly mutate the same fixture.
      compileValidator(scenario.Dto)(cloneInput(input));
    }
    return { ok: true };
  } catch (error) {
    if (error instanceof ValidationError) {
      return { ok: false, message: error.message };
    }
    throw error;
  }
}

function runZod(schema: z.ZodType, input: unknown): Outcome {
  const result = schema.safeParse(input);
  if (result.success) {
    return { ok: true };
  }
  return {
    ok: false,
    message: result.error.issues.map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`).join('; '),
  };
}

// ---------------------------------------------------------------------------
// Benchmark harness
// ---------------------------------------------------------------------------

interface BenchStats {
  /** Median operations per second. */
  hz: number;
  /** Median nanoseconds per operation. */
  nsPerOp: number;
}

let sink = 0;

function consume(value: unknown): void {
  // Touch the result so the engine cannot eliminate the work.
  if (typeof value === 'number') {
    sink += value;
  } else if (value === undefined || value === null) {
    sink ^= 1;
  } else {
    sink ^= 2;
  }
}

function bench(fn: () => unknown, options: { warmupMs?: number; rounds?: number } = {}): BenchStats {
  const { warmupMs = 30, rounds = 7 } = options;

  // Calibrate a batch size that takes at least ~1ms.
  let batch = 1;
  for (;;) {
    const start = performance.now();
    for (let i = 0; i < batch; i++) {
      consume(fn());
    }
    const elapsed = performance.now() - start;
    if (elapsed >= 1) {
      break;
    }
    batch *= 2;
  }

  // Warm up.
  const warmEnd = performance.now() + warmupMs;
  while (performance.now() < warmEnd) {
    for (let i = 0; i < batch; i++) {
      consume(fn());
    }
  }

  // Collect samples; median reduces the effect of GC / scheduler noise.
  const samples: number[] = [];
  for (let round = 0; round < rounds; round++) {
    const start = performance.now();
    for (let i = 0; i < batch; i++) {
      consume(fn());
    }
    const elapsed = performance.now() - start;
    samples.push((batch / elapsed) * 1000);
  }
  samples.sort((a, b) => a - b);
  const hz = samples[samples.length >> 1];
  return { hz, nsPerOp: 1e9 / hz };
}

function benchOurs(scenario: Scenario, input: unknown): BenchStats {
  // For `validate` mode, build the instance once so we measure validation only.
  const target = scenario.mode === 'validate' ? Object.assign(new scenario.Dto(), input as object) : undefined;
  return bench(() => {
    try {
      if (scenario.mode === 'validate') {
        validate(target!);
      } else {
        compileValidator(scenario.Dto)(cloneInput(input));
      }
      return 1;
    } catch (error) {
      return error instanceof Error ? error.message.length : 0;
    }
  });
}

function benchZod(schema: z.ZodType, input: unknown): BenchStats {
  return bench(() => {
    const result = schema.safeParse(input);
    return result.success ? 1 : result.error.message.length;
  });
}

function formatOps(hz: number): string {
  return hz >= 1_000_000 ? `${(hz / 1_000_000).toFixed(2)}M` : hz >= 1_000 ? `${(hz / 1_000).toFixed(1)}k` : hz.toFixed(0);
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('performance: @nestify-js/validator vs zod', () => {
  const scenarios = buildScenarios();

  it('agrees with zod on every input and reports error messages', () => {
    const rows: Array<Record<string, string>> = [];
    const mismatches: string[] = [];

    for (const scenario of scenarios) {
      for (const { label, input } of scenario.cases) {
        const ours = runOurs(scenario, input);
        const zod = runZod(scenario.schema, input);

        if (ours.ok !== zod.ok) {
          mismatches.push(
            `[${scenario.name} / ${label}] ours=${ours.ok} (${ours.message}) vs zod=${zod.ok} (${zod.message})`,
          );
        }
        if (!ours.ok) {
          expect(ours.message, `${scenario.name} / ${label} should have an error message`).toBeTruthy();
        }
        if (!zod.ok) {
          expect(zod.message, `${scenario.name} / ${label} should have a zod issue`).toBeTruthy();
        }

        rows.push({
          scenario: scenario.name,
          input: label,
          result: ours.ok ? 'valid' : 'invalid',
          'our message': ours.message ?? '',
          'zod message': zod.message ?? '',
        });
      }
    }

    console.table(rows);
    expect(mismatches, mismatches.join('\n')).toEqual([]);
  });

  it('benchmarks all scenarios and prints a comparison table', { timeout: 120_000 }, () => {
    const rows: Array<Record<string, string | number>> = [];

    for (const scenario of scenarios) {
      for (const { label, input } of scenario.cases) {
        const ours = benchOurs(scenario, input);
        const zod = benchZod(scenario.schema, input);
        const ratio = ours.hz / zod.hz;

        rows.push({
          scenario: scenario.name,
          input: label,
          'ours ops/s': formatOps(ours.hz),
          'zod ops/s': formatOps(zod.hz),
          'ours ns/op': Math.round(ours.nsPerOp),
          'zod ns/op': Math.round(zod.nsPerOp),
          'ours/zod': Number(ratio.toFixed(2)),
          faster: ratio >= 1 ? 'ours' : 'zod',
        });
      }
    }

    console.table(rows);

    const validRows = rows.filter((row) => String(row.input).startsWith('valid'));
    const ratios = rows.map((row) => Number(row['ours/zod']));
    const gmean = Math.exp(ratios.reduce((sum, value) => sum + Math.log(value), 0) / ratios.length);
    const validRatios = validRows.map((row) => Number(row['ours/zod']));
    const validGmean = Math.exp(validRatios.reduce((sum, value) => sum + Math.log(value), 0) / validRatios.length);
    console.log(
      `Geometric mean ours/zod — all cases: ${gmean.toFixed(2)}x (>1 means ours is faster); valid cases: ${validGmean.toFixed(2)}x`,
    );

    expect(rows.length).toBeGreaterThan(0);
    expect(sink).toBeTypeOf('number');
  });
});
