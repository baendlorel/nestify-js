import type { Constructor } from '@nestify-js/shared';
import { _getPrototypeOf, _isArray, _isNil, _ownKeys } from '@nestify-js/shared';
import { ValidationError } from './errors.js';
import {
  fieldMetas,
  type Check,
  type FieldMeta,
  type Rule,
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

function compileRule({ check, options, constraints, allowNil }: Rule): CompiledRule {
  return {
    check,
    each: options?.each === true,
    allowNil: allowNil === true,
    constraints: constraints ?? [],
    message: options?.message,
    context: options?.context,
  };
}

function compileField(key: PropertyKey, meta: FieldMeta): CompiledField {
  const property = String(key);
  return {
    key,
    property,
    eachProperty: `each value in ${property}`,
    optional: meta.optional === true,
    defaultValue: meta.defaultValue,
    when: meta.when ?? [],
    rules: (meta.checks ?? []).map(compileRule),
    type: meta.type,
    typeEach: meta.typeEach === true,
    transform: meta.transform,
    exposeName: meta.exposeName,
  };
}

export function getPlan(cls: Constructor): CompiledPlan {
  let plan = planCache.get(cls);
  if (plan !== undefined) {
    return plan;
  }

  const metas = fieldMetas(cls);
  const fields = _ownKeys(metas).map((key) => compileField(key, metas[key as PropertyKey]));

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

function checkEach(rule: CompiledRule, value: unknown, name: string): string | undefined {
  if (_isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      const failure = rule.check(value[i], name);
      if (failure !== undefined) {
        return failure;
      }
    }
    return undefined;
  }
  if (value instanceof Set || value instanceof Map) {
    for (const item of value.values()) {
      const failure = rule.check(item, name);
      if (failure !== undefined) {
        return failure;
      }
    }
    return undefined;
  }
  return rule.check(value, name);
}

function runRule(rule: CompiledRule, field: CompiledField, value: unknown): string | undefined {
  if (rule.allowNil && _isNil(value)) {
    return undefined;
  }
  return rule.each ? checkEach(rule, value, field.eachProperty) : rule.check(value, field.property);
}

/**
 * Run the compiled checks of every field against the values of `instance`.
 * @throws {ValidationError} on the first failing check
 */
export function validateWithPlan(plan: CompiledPlan, instance: object): void {
  const source = instance as Record<PropertyKey, unknown>;

  for (let fi = 0; fi < plan.fields.length; fi++) {
    const field = plan.fields[fi];
    const value = source[field.key];

    if (field.optional && _isNil(value)) {
      continue;
    }
    if (!field.when.every((check) => check(value))) {
      continue;
    }

    for (let ri = 0; ri < field.rules.length; ri++) {
      const rule = field.rules[ri];
      const failure = runRule(rule, field, value);
      if (failure !== undefined) {
        fail(plan, field, rule, instance, value, failure);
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
