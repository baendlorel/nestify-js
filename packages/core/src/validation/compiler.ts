import type { NestifyValidationCompiler } from '@core/types/validation.js';
import type { Constructor } from '@core/types/primitives.js';
import { compileValidator } from '@nestify-js/validator';

/**
 * Default validation compiler:
 * - accepts classes decorated by `@nestify-js/validator`
 * - uses `compileValidator`: converts and validates the plain object in place, without creating a DTO instance
 * - throws `ValidationError` (mapped to `BadRequestException` by the args pipe)
 */
export const defaultValidationCompiler: NestifyValidationCompiler = compileValidator as any;
