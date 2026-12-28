import type { Constructor } from '@nestify-js/shared';
import { _getPrototypeOf, _isArray, _isNil } from '@nestify-js/shared';
import { ValidationError } from './errors.js';
import {
  fieldMetas,
  type Check,
  type TransformFn,
  type ValidationArguments,
  type ValidationOptions,
} from './metadata.js';

/** A rule compiled from one decorator on a field. */
interface CompiledRule {
  check: Check;
  each: boolean;
  allowNil: boolean;
  constraints: unknown[];
  message: ValidationOptions['message'];
  context: unknown;
}

/** A field compiled from its metadata. */
export interface CompiledField {
  key: PropertyKey;
  /** `String(key)`, used as the field name in default and formatted messages. */
  property: string;
  /** `each value in ${property}`, used as the name for `each: true` checks. */
  eachProperty: string;
  optional: boolean;
  defaultValue?: (raw: any) => unknown;
  when: Array<(value: unknown) => boolean>;
  rules: CompiledRule[];
  type?: () => unknown;
  typeEach: boolean;
  transform?: TransformFn;
  exposeName?: string | ((obj: any) => string);
}

/** Validation + conversion plan of one class, built once and reused for every input. */
export interface CompiledPlan {
  targetName: string;
  fields: CompiledField[];
}

const planCache = new WeakMap<Constructor, CompiledPlan>();

export function getPlan(cls: Constructor): CompiledPlan {
  let plan = planCache.get(cls);
  if (plan !== undefined) {
    return plan;
  }

  const metas = fieldMetas(cls);
  const fields: CompiledField[] = [];

  for (const key of Reflect.ownKeys(metas)) {
    const meta = metas[key as PropertyKey];
    const optional = meta.optional === true;
    const when = meta.when ?? [];
    const checks = meta.checks ?? [];

    const property = String(key);
    const rules: CompiledRule[] = [];
    for (let i = 0; i < checks.length; i++) {
      const { check, options, constraints, allowNil } = checks[i];
      const each = options?.each === true;
      rules.push({
        check,
        each,
        allowNil: allowNil === true,
        constraints: constraints ?? [],
        message: options?.message,
        context: options?.context,
      });
    }

    fields.push({
      key,
      property,
      eachProperty: `each value in ${property}`,
      optional,
      defaultValue: meta.defaultValue,
      when,
      rules,
      type: meta.type,
      typeEach: meta.typeEach === true,
      transform: meta.transform,
      exposeName: meta.exposeName,
    });
  }

  plan = { targetName: (cls as { name?: string })?.name ?? '', fields };
  planCache.set(cls, plan);
  return plan;
}

function constraintToString(constraint: unknown): string {
  if (_isArray(constraint)) {
    return constraint.join(', ');
  }
  return String(typeof constraint === 'symbol' ? constraint.description : constraint);
}

/** Same placeholders as `class-validator`. */
function formatMessage(message: NonNullable<ValidationOptions['message']>, args: ValidationArguments): string {
  const { value, property, targetName, constraints } = args;
  const tokens = constraints.map((c, i): [string, string] => [`$constraint${i + 1}`, constraintToString(c)]);
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    tokens.push(['$value', String(value)]);
  }
  tokens.push(['$property', property], ['$target', targetName]);

  let text = typeof message === 'function' ? message(args) : message;
  for (const [token, replacement] of tokens) {
    // A replacer function keeps `$&` and the like in the replacement literal.
    text = text.replaceAll(token, () => replacement);
  }
  return text;
}

function fail(
  plan: CompiledPlan,
  field: CompiledField,
  rule: CompiledRule,
  instance: object,
  value: unknown,
  failure: string,
): never {
  let message = failure;
  if (rule.message !== undefined) {
    const args: ValidationArguments = {
      value,
      property: field.property,
      targetName: plan.targetName,
      object: instance,
      constraints: rule.constraints,
    };
    message = formatMessage(rule.message, args);
  }
  throw new ValidationError(field.property, message, rule.context);
}

/**
 * Run the compiled checks of every field against the values of `instance`.
 * @throws {ValidationError} on the first failing check
 */
export function validateWithPlan(plan: CompiledPlan, instance: object): void {
  const source = instance as Record<PropertyKey, unknown>;
  const { fields } = plan;

  for (let fi = 0; fi < fields.length; fi++) {
    const field = fields[fi];
    const value = source[field.key];

    if (field.optional && _isNil(value)) {
      continue;
    }

    const when = field.when;
    let active = true;
    for (let wi = 0; wi < when.length; wi++) {
      if (!when[wi](value)) {
        active = false;
        break;
      }
    }
    if (!active) {
      continue;
    }

    const rules = field.rules;
    for (let ri = 0; ri < rules.length; ri++) {
      const rule = rules[ri];
      if (rule.allowNil && _isNil(value)) {
        continue;
      }

      if (!rule.each) {
        const failure = rule.check(value, field.property);
        if (failure !== undefined) {
          fail(plan, field, rule, instance, value, failure);
        }
        continue;
      }

      // `each: true`: arrays are the common case, Set / Map iterate their values, anything else is one item.
      if (_isArray(value)) {
        for (let i = 0; i < value.length; i++) {
          const failure = rule.check(value[i], field.eachProperty);
          if (failure !== undefined) {
            fail(plan, field, rule, instance, value, failure);
          }
        }
      } else if (value instanceof Set || value instanceof Map) {
        for (const item of value.values()) {
          const failure = rule.check(item, field.eachProperty);
          if (failure !== undefined) {
            fail(plan, field, rule, instance, value, failure);
          }
        }
      } else {
        const failure = rule.check(value, field.eachProperty);
        if (failure !== undefined) {
          fail(plan, field, rule, instance, value, failure);
        }
      }
    }
  }
}

/**
 * Run the registered checks of every field against the current values of `instance`.
 * The class is inferred from `instance`'s prototype; plain objects without a DTO
 * prototype have no fields and pass.
 * @throws {ValidationError} on the first failing check
 */
export function validate(instance: object): void {
  const proto = _getPrototypeOf(instance);
  if (_isNil(proto)) {
    return;
  }
  const plan = getPlan(proto.constructor as Constructor);
  validateWithPlan(plan, instance);
}
