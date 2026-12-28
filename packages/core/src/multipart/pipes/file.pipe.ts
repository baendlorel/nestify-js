import { NestifyError } from '@core/asserts/error.js';
import type { NestifyPipeLike } from '@core/types/middleware.js';
import type { FileUploadMeta, MultipartFile } from '@core/types/multipart.js';

import { sym } from '@nestify-js/shared';
import { BadRequestException, HttpException, PayloadTooLargeException } from '@core/exceptions/index.js';
import { ExecutionContext } from '@core/common/execution-context.js';
import { metaGet } from '@core/register/meta.js';
import { _PipeSet } from '@core/decorators/middlewares/pipe.js';
import { UploadedFile } from '../uploaded-file.js';

/**
 * Pipe for handling file uploads
 * Integrates with @fastify/multipart to process uploaded files
 *
 * Note: Requires @fastify/multipart to be installed and registered with Fastify
 */
class PipeFile implements NestifyPipeLike {
  async transform(context: ExecutionContext, input: any = {}): Promise<any> {
    const request = context.switchToHttp().getRequest();
    const sourceClass = context.getClass();
    const handler = context.getHandler();
    const handlerName = handler.name;

    const fileMeta = metaGet<Record<string, FileUploadMeta>>(sourceClass, [sym.file]);

    if (!fileMeta) {
      return input;
    }

    const uploadMeta = fileMeta[handlerName];

    if (!uploadMeta) {
      return input;
    }
    const { fieldName, multiple, limits } = uploadMeta;
    // FIXED 即使插件全局关闭了超限异常，文件管道也不能把截断的内容当作成功上传。
    const partOptions = { limits, throwFileSizeLimit: true };

    // Check if multipart plugin is registered
    if (!request.isMultipart || !request.isMultipart()) {
      // FIXED 非 multipart 请求是客户端错误，按 400 返回，不再当作 500。
      throw new BadRequestException('Request is not multipart/form-data. Did you register @fastify/multipart plugin?');
    }

    try {
      if (multiple) {
        const files: MultipartFile[] = [];
        const parts = request.parts(partOptions);

        for await (const part of parts) {
          if (part.type === 'file') {
            if (!fieldName || part.fieldname === fieldName) {
              const uploadedFile = new UploadedFile(part);
              // FIXED 在交给处理方法前消费流并检查截断，避免部分文件被当作完整文件。
              await uploadedFile.toBuffer();
              files.push(uploadedFile);
            } else {
              await part.file.resume();
            }
          } else {
            continue;
          }
        }

        return { ...input, files };
      } else {
        const file = await request.file(partOptions);

        if (!file) {
          // FIXED 未上传文件是客户端错误，按 400 返回。
          throw new BadRequestException(`No file uploaded${fieldName ? ` for field "${fieldName}"` : ''}`);
        }

        if (fieldName && file.fieldname !== fieldName) {
          // FIXED 字段名不匹配是客户端错误，按 400 返回。
          throw new BadRequestException(`Expected file field "${fieldName}" but got "${file.fieldname}"`);
        }

        const uploadedFile = new UploadedFile(file);
        // FIXED 单文件也先检查大小；即使处理方法不读取文件，也必须拒绝超限上传。
        await uploadedFile.toBuffer();
        return { ...input, file: uploadedFile };
      }
    } catch (e) {
      // FIXED 管道内抛出的 HTTP 异常（缺文件 / 字段不匹配 / 413 等）直接透传，不再被包装成 500。
      if (e instanceof HttpException) {
        throw e;
      }
      const code = e instanceof Error && 'code' in e ? String((e as { code: unknown }).code) : '';
      if (code === 'FST_REQ_FILE_TOO_LARGE') {
        // FIXED 保留 413 语义，避免被通用上传错误包装为其他状态。
        throw new PayloadTooLargeException('File exceeds the configured size limit');
      }
      // FIXED 文件数量 / parts / 字段数量超限同样是 413，不再变成 500 并暴露插件原始消息。
      if (code === 'FST_FILES_LIMIT' || code === 'FST_PARTS_LIMIT' || code === 'FST_FIELDS_LIMIT') {
        throw new PayloadTooLargeException('Upload exceeds the configured count limits');
      }
      // FIXED 非法 multipart 请求体 / 协议违规 / 非法 JSON 字段都是客户端错误，按 400 返回。
      if (
        code === 'FST_INVALID_MULTIPART_CONTENT_TYPE' ||
        code === 'FST_PROTO_VIOLATION' ||
        code === 'FST_INVALID_JSON_FIELD_ERROR'
      ) {
        throw new BadRequestException('Invalid multipart request');
      }
      // FIXED 未知错误（含插件的 FST_FILE_BUFFER_NOT_FOUND / FST_NO_FORM_DATA 等服务端错误）按 500 处理：
      // 不回显原始 message，原始错误挂在 cause 上供日志序列化保留现场。
      const err = new NestifyError('File upload failed');
      err.cause = e;
      throw err;
    }
  }
}

_PipeSet(PipeFile);

export { PipeFile };
