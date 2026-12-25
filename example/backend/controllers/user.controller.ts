import { Controller } from '../../../packages/core/src/decorators/router/controller.js';
import { Get, Post, Patch, Delete } from '../../../packages/core/src/decorators/router/http-methods.js';
import { Body, Params, Query } from '../../../packages/core/src/decorators/pipes.js';
import { UseGuards } from '../../../packages/core/src/decorators/middlewares/guard.js';
import { UseInterceptors } from '../../../packages/core/src/decorators/middlewares/interceptor.js';
import { UseFilters } from '../../../packages/core/src/decorators/middlewares/filter.js';
import { Inject } from '../../../packages/core/src/decorators/inject.js';
import type { FastifyRequest, FastifyReply } from 'fastify';

import { UserService } from '../services/user.service.js';
import { RolesGuard } from '../guards/roles.guard.js';
import { Roles } from '../decorators/roles.decorator.js';
import { TransformInterceptor } from '../interceptors/transform.interceptor.js';
import { HttpExceptionFilter } from '../filters/http-exception.filter.js';
import { ParseIntPipe } from '../pipes/parse-int.pipe.js';
import { BadRequestException } from '../../../packages/core/src/exceptions/index.js';

@Controller('api/users')
@UseInterceptors(TransformInterceptor)
@UseFilters(HttpExceptionFilter)
export class UserController {
  @Inject(UserService)
  private userService!: UserService;

  @Get()
  findAll(req: FastifyRequest) {
    const role = (req.query as any)?.role;
    const users = this.userService.findAll();
    if (role) {
      return users.filter((u) => u.role === role);
    }
    return users;
  }

  @Get(':id')
  findOne(req: FastifyRequest) {
    const id = parseInt((req.params as any).id, 10);
    if (isNaN(id)) {
      throw new BadRequestException('Invalid user ID');
    }
    const user = this.userService.findById(id);
    if (!user) {
      throw new BadRequestException(`User with id ${id} not found`);
    }
    return user;
  }

  @Post()
  @Body()
  @UseGuards(RolesGuard)
  @Roles(['admin'])
  create(body: any) {
    const { username, email, role } = body;
    if (!username || !email) {
      throw new BadRequestException('username and email are required');
    }
    return this.userService.create({ username, email, role: role || 'user' });
  }

  @Patch(':id')
  @Body()
  @UseGuards(RolesGuard)
  @Roles(['admin'])
  update(body: any, reply: FastifyReply, req: FastifyRequest) {
    const id = parseInt((req.params as any).id, 10);
    if (isNaN(id)) {
      throw new BadRequestException('Invalid user ID');
    }
    const user = this.userService.update(id, body);
    if (!user) {
      throw new BadRequestException(`User with id ${id} not found`);
    }
    return user;
  }

  @Delete(':id')
  @UseGuards(RolesGuard)
  @Roles(['admin'])
  delete(req: FastifyRequest) {
    const id = parseInt((req.params as any).id, 10);
    if (isNaN(id)) {
      throw new BadRequestException('Invalid user ID');
    }
    const success = this.userService.delete(id);
    if (!success) {
      throw new BadRequestException(`User with id ${id} not found`);
    }
    return { message: 'User deleted successfully' };
  }
}
