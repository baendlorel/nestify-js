import multipart from '@fastify/multipart';
import type { FastifyRequest } from 'fastify';
import { describe, expect, it } from 'vitest';
import { IsInt, Type } from '@nestify-js/validator';
import {
  Args,
  Controller,
  File,
  Files,
  Module,
  Params,
  PipeFile,
  Post,
  nestify,
  type MultipartFile,
} from '@core/index.js';

const payload = (content: string) =>
  `--boundary\r\nContent-Disposition: form-data; name="file"; filename="test.txt"\r\nContent-Type: text/plain\r\n\r\n${content}\r\n--boundary--\r\n`;

describe('multipart file size limits', () => {
  @Controller()
  class ControllerClass {
    @Post('single')
    @File({ limits: { fileSize: 3 } })
    async single({ file }: { file: MultipartFile }) {
      return { size: (await file.toBuffer()).length };
    }

    @Post('multiple')
    @Files({ limits: { fileSize: 3 } })
    async multiple({ files }: { files: MultipartFile[] }) {
      return { size: (await files[0].toBuffer()).length };
    }

    @Post('stream')
    @File({ limits: { fileSize: 3 } })
    async stream({ file }: { file: MultipartFile }) {
      let size = 0;
      for await (const chunk of file.file) size += chunk.length;
      return { size };
    }

    @Post('unread')
    @File({ limits: { fileSize: 3 } })
    unread() {
      return { size: 2 };
    }

    @Post('count')
    @Files({ limits: { files: 1, fileSize: 1024 } })
    count({ files }: { files: MultipartFile[] }) {
      return { n: files.length };
    }
  }
  @Module({ controllers: [ControllerClass], providers: [PipeFile] })
  class App {}

  for (const route of ['single', 'multiple', 'stream', 'unread']) {
    it(`rejects oversized ${route} uploads, even when the plugin disables size errors`, async () => {
      const app = await nestify(App, { plugins: [[multipart, { throwFileSizeLimit: false }]] });
      try {
        const request = (content: string) =>
          app.inject({
            method: 'POST',
            url: `/${route}/`,
            headers: { 'content-type': 'multipart/form-data; boundary=boundary' },
            payload: payload(content),
          });
        const valid = await request('ab');
        expect(valid.statusCode).toBe(200);
        expect(valid.json()).toEqual({ size: 2 });
        const boundary = await request('abc');
        expect(boundary.statusCode).toBe(200);
        expect(boundary.json()).toEqual({ size: route === 'unread' ? 2 : 3 });
        const large = await request('abcdef');
        expect(large.statusCode).toBe(413);
        expect(large.json().message).toContain('size limit');
      } finally {
        await app.close();
      }
    });
  }

  it('rejects uploads exceeding the file count limit with 413', async () => {
    const app = await nestify(App, { plugins: [[multipart, {}]] });
    try {
      const body = [
        '--boundary\r\nContent-Disposition: form-data; name="f"; filename="a.txt"\r\n\r\nA\r\n',
        '--boundary\r\nContent-Disposition: form-data; name="f"; filename="b.txt"\r\n\r\nB\r\n',
        '--boundary--\r\n',
      ].join('');
      const response = await app.inject({
        method: 'POST',
        url: '/count/',
        headers: { 'content-type': 'multipart/form-data; boundary=boundary' },
        payload: body,
      });
      expect(response.statusCode).toBe(413);
      expect(response.json().message).toContain('count limits');
    } finally {
      await app.close();
    }
  });
});

describe('uploads combined with argument decorators', () => {
  class IdDto {
    @Type(() => Number)
    @IsInt()
    id!: number;
  }

  @Controller()
  class ControllerClass {
    @Post('args/:id')
    @Args({ params: IdDto })
    @File()
    async args({ params, file }: { params: IdDto; file: MultipartFile }, req: FastifyRequest) {
      return { id: params.id, size: (await file.toBuffer()).length, url: req.url };
    }

    @Post('files/:id')
    @Args({ params: IdDto })
    @Files()
    files({ params, files }: { params: IdDto; files: MultipartFile[] }, req: FastifyRequest) {
      return { id: params.id, size: files.length, url: req.url };
    }
  }
  @Module({ controllers: [ControllerClass], providers: [PipeFile] })
  class App {}

  it('passes the upload between the arguments and the request', async () => {
    const app = await nestify(App, { plugins: [[multipart, {}]] });
    try {
      const request = (url: string) =>
        app.inject({
          method: 'POST',
          url,
          headers: { 'content-type': 'multipart/form-data; boundary=boundary' },
          payload: payload('ab'),
        });
      expect((await request('/args/7')).json()).toEqual({ id: 7, size: 2, url: '/args/7' });
      expect((await request('/files/7')).json()).toEqual({ id: 7, size: 1, url: '/files/7' });
    } finally {
      await app.close();
    }
  });
});

describe('multipart client errors are 400, not 500', () => {
  @Controller()
  class ClientErrorController {
    @Post('need-file')
    @File('file')
    needFile({ file }: { file: MultipartFile }) {
      return { name: file.filename };
    }
  }
  @Module({ controllers: [ClientErrorController], providers: [PipeFile] })
  class ClientErrorApp {}

  const withApp = async (fn: (app: Awaited<ReturnType<typeof nestify>>) => Promise<void>) => {
    const app = await nestify(ClientErrorApp, { plugins: [[multipart, {}]] });
    try {
      await fn(app);
    } finally {
      await app.close();
    }
  };

  it('rejects non-multipart requests with 400', async () => {
    await withApp(async (app) => {
      const res = await app.inject({
        method: 'POST',
        url: '/need-file/',
        headers: { 'content-type': 'application/json' },
        payload: { hello: 'world' },
      });
      expect(res.statusCode).toBe(400);
      expect(res.json().message).toContain('multipart');
    });
  });

  it('rejects a missing file with 400', async () => {
    await withApp(async (app) => {
      const res = await app.inject({
        method: 'POST',
        url: '/need-file/',
        headers: { 'content-type': 'multipart/form-data; boundary=boundary' },
        payload: '--boundary\r\nContent-Disposition: form-data; name="note"\r\n\r\nhello\r\n--boundary--\r\n',
      });
      expect(res.statusCode).toBe(400);
      expect(res.json().message).toContain('No file uploaded');
    });
  });

  it('rejects a mismatched field name with 400', async () => {
    await withApp(async (app) => {
      const res = await app.inject({
        method: 'POST',
        url: '/need-file/',
        headers: { 'content-type': 'multipart/form-data; boundary=boundary' },
        payload:
          '--boundary\r\nContent-Disposition: form-data; name="other"; filename="test.txt"\r\nContent-Type: text/plain\r\n\r\nab\r\n--boundary--\r\n',
      });
      expect(res.statusCode).toBe(400);
      expect(res.json().message).toContain('Expected file field');
    });
  });
});
