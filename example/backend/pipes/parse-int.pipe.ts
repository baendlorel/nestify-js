import { Pipe } from '../../../packages/core/src/decorators/middlewares/pipe.js';
import { ExecutionContext } from '../../../packages/core/src/common/execution-context.js';
import { NestifyPipe, PipeFullSchema } from '../../../packages/core/src/types/middleware.js';
import { BadRequestException } from '../../../packages/core/src/exceptions/index.js';

@Pipe()
export class ParseIntPipe implements NestifyPipe {
  async transform(_context: ExecutionContext, input: any = {}, _schema?: PipeFullSchema): Promise<any> {
    if (!input || typeof input !== 'object' || !('id' in input)) {
      return input;
    }

    const value = (input as { id: unknown }).id;
    const val = parseInt(String(value), 10);
    if (isNaN(val)) {
      throw new BadRequestException(`Validation failed: "${String(value)}" is not an integer`);
    }

    return { ...input, id: val };
  }
}
