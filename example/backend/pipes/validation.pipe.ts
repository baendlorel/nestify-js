import { Pipe } from '../../../packages/core/src/decorators/middlewares/pipe.js';
import { ExecutionContext } from '../../../packages/core/src/common/execution-context.js';
import { NestifyPipe, PipeFullSchema } from '../../../packages/core/src/types/middleware.js';
import { BadRequestException } from '../../../packages/core/src/exceptions/index.js';

@Pipe()
export class ValidationPipe implements NestifyPipe {
  async transform(_context: ExecutionContext, input: any = {}, schema?: PipeFullSchema): Promise<any> {
    // Simple validation: check if object has required fields
    if (schema?.body && input) {
      const value = typeof input === 'object' && 'body' in input ? input.body : input;
      const bodySchema = schema.body as { required?: string[] };

      if (bodySchema?.required && Array.isArray(bodySchema.required)) {
        for (const field of bodySchema.required) {
          if (value?.[field] === undefined || value[field] === null || value[field] === '') {
            throw new BadRequestException(`Field '${field}' is required`);
          }
        }
      }
    }

    return input;
  }
}
