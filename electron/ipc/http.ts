import { app, net } from 'electron';
import { createHttpFaultInjector } from '../service/http-fault';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import https from 'node:https';
import type { ClientRequest, IncomingMessage } from 'node:http';
import { StringDecoder } from 'node:string_decoder';
import { runtimeLogger } from '../runtimeLogger';
import type { registerLibraryAccessLockIpc } from '../service/libraryAccessLockIpc';
import { BINARY_READ_TIMEOUT_MS, type BinaryFetchOptions } from '../../src/shared/binary-fetch';
import { createBinaryReadRegistry, type BinaryReadWorkspace } from './binary-read-registry';

// Query values can themselves be complete visited URLs (notably bookmark matching).
function requestPathForLog(value: string): string {
  try { return new URL(value).pathname; }
  catch { return '<invalid-url>'; }
}

function reportFetchFailure(error: unknown): never {
  const message = error instanceof Error ? error.message : String(error);
  // Electron also prints rejected IPC handlers. Preserve the network failure code
  // when a transport includes the attempted URL in its message.
  const safe = /https?(?::|%3a)/i.test(message)
    ? message.match(/\b(?:ERR_[A-Z_]+|E[A-Z]{3,})\b/)?.[0] ?? 'ERR_FAILED'
    : message;
  runtimeLogger.error('HTTP request failed:', safe);
  throw new Error(safe);
}

function escapeMultipartDispositionValue(value: string): string {
  return String(value)
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\r/g, '')
    .replace(/\n/g, '');
}

function encodeRFC5987Value(value: string): string {
  return encodeURIComponent(value).replace(
    /['()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

function buildFileContentDisposition(fileName: string): string {
  const escaped = escapeMultipartDispositionValue(fileName);
  const encoded = encodeRFC5987Value(fileName);
  return `Content-Disposition: form-data; name="file"; filename="${escaped}"; filename*=UTF-8''${encoded}\r\n`;
}

export function registerHttpIpc(ipcMain: Electron.IpcMain, libraryAccess?: ReturnType<typeof registerLibraryAccessLockIpc>, workspace?: BinaryReadWorkspace) {
  const consumeHttpFault = createHttpFaultInjector(!app.isPackaged && Boolean(process.env.VITE_DEV_SERVER_URL), process.env.OMNIFLOW_HTTP_FAULT || '');
  type PresignedPutRuntime = {
    uploadId: string;
    partNumber: number;
    request: ClientRequest;
    fileStream: fs.ReadStream;
    sender: Electron.WebContents;
    totalBytes: number;
    uploadedBytes: number;
    startedAt: number;
    lastProgressAt: number;
    aborted: boolean;
  };

  // 同一 uploadId 下的多个 part 共享 runtime 列表，abort 时统一杀掉所有 in-flight part 请求。
  const activeUploads = new Map<string, Set<PresignedPutRuntime>>();

  const registerRuntime = (runtime: PresignedPutRuntime) => {
    let bucket = activeUploads.get(runtime.uploadId);
    if (!bucket) {
      bucket = new Set();
      activeUploads.set(runtime.uploadId, bucket);
    }
    bucket.add(runtime);
  };

  const unregisterRuntime = (runtime: PresignedPutRuntime) => {
    const bucket = activeUploads.get(runtime.uploadId);
    if (!bucket) return;
    bucket.delete(runtime);
    if (bucket.size === 0) activeUploads.delete(runtime.uploadId);
  };

  const sendUploadProgress = (runtime: PresignedPutRuntime, force = false) => {
    const now = Date.now();
    if (!force && now - runtime.lastProgressAt < 80) return;
    runtime.lastProgressAt = now;

    const elapsedMs = Math.max(now - runtime.startedAt, 1);
    const speedBps = Math.floor((runtime.uploadedBytes * 1000) / elapsedMs);
    const percentage = runtime.totalBytes > 0
      ? Math.min((runtime.uploadedBytes / runtime.totalBytes) * 100, 100)
      : 0;

    runtime.sender.send('http:upload:progress', {
      uploadId: runtime.uploadId,
      partNumber: runtime.partNumber,
      uploadedBytes: runtime.uploadedBytes,
      totalBytes: runtime.totalBytes,
      percentage,
      speedBps,
    });
  };

  ipcMain.handle("http:fetch", async (event, url: string, options: any = {}) => {
    runtimeLogger.debug("http:fetch start");
    runtimeLogger.debug("http:fetch request:", {
      method: options.method || "GET",
      path: requestPathForLog(url),
      headerNames: Object.keys(options.headers || {}),
      hasBody: Boolean(options.body),
    });
    return new Promise((resolve, reject) => {
      const unlockHeader = libraryAccess?.headerFor(event, url, options.headers, options.body);
      const request = net.request({ url, method: options.method || "GET", ...(unlockHeader && { redirect: 'error' }) });

      if (options.headers) {
        Object.entries(options.headers).forEach(([key, value]) => {
          request.setHeader(key, value as string);
        });
      }
      if (unlockHeader) request.setHeader(...unlockHeader);
      let body = "";
      const decoder = new StringDecoder('utf8');
      request.on("response", (response) => {
        if (unlockHeader) libraryAccess?.observeStatus(response.statusCode, unlockHeader[1]);
        runtimeLogger.debug("http:fetch response");
        runtimeLogger.debug("http:fetch status:", response.statusCode);
        runtimeLogger.debug("http:fetch header names:", Object.keys(response.headers));

        response.on("data", (chunk) => {
          runtimeLogger.debug(`http:fetch chunk length: ${chunk.length}`);
          body += decoder.write(chunk);
        });
        response.on("end", () => {
          const fault = consumeHttpFault(options.method || 'GET', url, response.statusCode);
          if (fault === 'drop-response') { reject(new Error('synthetic network response drop')); return; }
          if (fault === 'timeout') { setTimeout(() => reject(new Error('synthetic network timeout')), 5000); return; }
          body += decoder.end();
          runtimeLogger.debug("http:fetch body bytes:", Buffer.byteLength(body));
          let parsedBody: any;
          try {
            parsedBody = JSON.parse(body);
          } catch {
            parsedBody = body;
          }
          resolve({
            status: response.statusCode,
            headers: response.headers,
            body: parsedBody,
          });
        });
      });
      request.on("error", reject);
      if (options.body) {
        request.write(options.body);
      }
      request.end();
    }).catch(reportFetchFailure);
  });

  const binaryReads = createBinaryReadRegistry(workspace);
  ipcMain.handle("http:fetch-binary:abort", binaryReads.abort);
  ipcMain.handle("http:fetch-binary", async (event, url: string, options: BinaryFetchOptions = {}) => {
    runtimeLogger.debug("http:fetch-binary start");
    runtimeLogger.debug("http:fetch-binary request:", {
      method: options.method || "GET",
      path: requestPathForLog(url),
      headerNames: Object.keys(options.headers || {}),
    });
    return new Promise((resolve, reject) => {
      const tracked = options.requestId !== undefined;
      if (tracked && ((options.method ?? 'GET') !== 'GET' || options.body !== undefined)) {
        throw new Error('Invalid binary read method');
      }
      const maxBytes = Math.max(0, Number(options.maxBytes || 0));
      const requestedTimeout = Number(options.timeoutMs);
      const timeoutMs = tracked && !(requestedTimeout > 0 && requestedTimeout <= BINARY_READ_TIMEOUT_MS)
        ? BINARY_READ_TIMEOUT_MS : requestedTimeout;
      const chunks: Buffer[] = [];
      let receivedBytes = 0;
      let settled = false;
      let timeout: ReturnType<typeof setTimeout> | undefined;

      let unregister: (() => void) | undefined;
      let request: Electron.ClientRequest | undefined;

      const settle = (complete: (value: unknown) => void, value: unknown, abort = false) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        chunks.length = 0;
        unregister?.();
        complete(value);
        // Electron can synchronously emit abort/close, including on truncation.
        if (abort) {
          try { request?.abort(); } catch { /* already closed */ }
        }
      };
      const fail = (error: unknown) => settle(reject, error, true);
      const interrupted = () => {
        if (!settled) settle(reject, new Error('Binary HTTP request interrupted'));
      };
      if (options.requestId !== undefined) {
        unregister = binaryReads.register(event, options.requestId, () => settle(resolve, null, true));
      }
      try {
        const unlockHeader = libraryAccess?.headerFor(event, url, options.headers);
        request = net.request({ url, method: options.method || 'GET', ...(unlockHeader && { redirect: 'error' }) });
        request.on('error', fail);
        request.on('abort', interrupted);
        for (const [key, value] of Object.entries(options.headers ?? {})) request.setHeader(key, value);
        if (unlockHeader) request.setHeader(...unlockHeader);
        request.on('response', response => {
          response.on('error', fail);
          if (settled) return;
          if (unlockHeader) libraryAccess?.observeStatus(response.statusCode, unlockHeader[1]);
          const finish = (truncated: boolean) => {
            if (settled) return;
            try {
              settle(resolve, {
                base64: Buffer.concat(chunks).toString('base64'),
                headers: response.headers,
                receivedBytes,
                status: response.statusCode,
                truncated,
              }, truncated);
            } catch (error) { fail(error); }
          };
          // The request writable can close before the response arrives. Follow the incoming body.
          response.on('aborted', interrupted);
          response.on('end', () => finish(false));
          response.on('data', chunk => {
            if (settled) return;
            const truncated = maxBytes > 0 && receivedBytes + chunk.length > maxBytes;
            const next = truncated ? chunk.subarray(0, maxBytes - receivedBytes) : chunk;
            if (next.length > 0) {
              chunks.push(next);
              receivedBytes += next.length;
            }
            if (truncated) finish(true);
          });
        });
        if (Number.isFinite(timeoutMs) && timeoutMs > 0) {
          timeout = setTimeout(() => fail(new Error('Binary HTTP request timed out')), timeoutMs);
        }
        if (options.body) request.write(options.body);
        request.end();
      } catch (error) { fail(error); }
    }).catch(reportFetchFailure);
  });

  // 单 multipart/form-data POST：仅服务于头像这类小文件、走后端代理保存的旧链路。
  // 文件节点上传已迁移到 http:upload:presigned-put。
  type FormDataUploadRuntime = {
    request: ClientRequest;
    fileStream: fs.ReadStream;
    aborted: boolean;
  };
  const activeFormDataUploads = new Map<string, FormDataUploadRuntime>();

  ipcMain.handle("http:upload:formdata:abort", async (_event, uploadId: string) => {
    const runtime = activeFormDataUploads.get(uploadId);
    if (!runtime) return false;
    runtime.aborted = true;
    activeFormDataUploads.delete(uploadId);
    try { runtime.fileStream.destroy(new Error('UPLOAD_ABORTED')); } catch { /* ignore */ }
    try { runtime.request.destroy(new Error('UPLOAD_ABORTED')); } catch { /* ignore */ }
    return true;
  });

  ipcMain.handle("http:upload:formdata", async (
    _event,
    url: string,
    filePath: string,
    formDataParams: Record<string, string> = {},
    headers: Record<string, string> = {},
    uploadId?: string,
  ) => {
    return new Promise((resolve, reject) => {
      let stat: fs.Stats;
      try {
        stat = fs.statSync(filePath);
      } catch (error) {
        reject(new Error(`读取上传文件失败: ${filePath} (${String(error)})`));
        return;
      }
      if (!stat.isFile()) {
        reject(new Error(`上传目标不是文件: ${filePath}`));
        return;
      }

      const boundary = '----WebKitFormBoundary' + Math.random().toString(36).substring(2);
      const currentUploadId = uploadId || `formdata-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const fileName = path.basename(filePath);
      const fieldsPrefix = Object.entries(formDataParams).map(([key, value]) => (
        `--${boundary}\r\n` +
        `Content-Disposition: form-data; name="${escapeMultipartDispositionValue(key)}"\r\n\r\n` +
        `${value}\r\n`
      )).join('');
      const filePrefix =
        `--${boundary}\r\n` +
        buildFileContentDisposition(fileName) +
        `Content-Type: application/octet-stream\r\n\r\n`;
      const fileSuffix = `\r\n--${boundary}--\r\n`;
      const contentLength =
        Buffer.byteLength(fieldsPrefix) + Buffer.byteLength(filePrefix) + stat.size + Buffer.byteLength(fileSuffix);

      const finalHeaders = {
        ...headers,
        'Content-Type': `multipart/form-data; boundary=${boundary}`,
        'Content-Length': String(contentLength),
      };

      const parsedUrl = new URL(url);
      const transport = parsedUrl.protocol === 'https:' ? https : http;
      const request = transport.request({
        protocol: parsedUrl.protocol,
        hostname: parsedUrl.hostname,
        port: parsedUrl.port ? Number(parsedUrl.port) : undefined,
        path: `${parsedUrl.pathname}${parsedUrl.search}`,
        method: 'POST',
        headers: finalHeaders,
      });

      const fileStream = fs.createReadStream(filePath, { highWaterMark: 1024 * 1024 });
      const runtime: FormDataUploadRuntime = { request, fileStream, aborted: false };
      activeFormDataUploads.set(currentUploadId, runtime);

      let settled = false;
      const safeResolve = (payload: unknown) => {
        if (settled) return;
        settled = true;
        activeFormDataUploads.delete(currentUploadId);
        resolve(payload);
      };
      const safeReject = (error: unknown) => {
        if (settled) return;
        settled = true;
        activeFormDataUploads.delete(currentUploadId);
        reject(error);
      };

      let responseBody = '';
      const decoder = new StringDecoder('utf8');
      request.on('response', (response: IncomingMessage) => {
        response.on('data', (chunk: Buffer) => { responseBody += decoder.write(chunk); });
        response.on('end', () => {
          responseBody += decoder.end();
          let parsedBody: any;
          try { parsedBody = JSON.parse(responseBody); } catch { parsedBody = responseBody; }
          safeResolve({ status: response.statusCode, body: parsedBody });
        });
      });

      request.on('error', (err: Error) => {
        if (runtime.aborted) {
          safeReject(new Error('UPLOAD_ABORTED'));
          return;
        }
        try { fileStream.destroy(err); } catch { /* ignore */ }
        safeReject(err);
      });

      request.write(fieldsPrefix);
      request.write(filePrefix);

      fileStream.on('end', () => {
        if (runtime.aborted) return;
        request.write(fileSuffix);
        request.end();
      });

      fileStream.on('error', (err) => {
        if (runtime.aborted) {
          safeReject(new Error('UPLOAD_ABORTED'));
          return;
        }
        try { request.destroy(err as Error); } catch { /* ignore */ }
        safeReject(err);
      });

      fileStream.pipe(request, { end: false });
    });
  });

  // 取消整个 upload 会话：杀掉所有还在飞的 part 请求。usecase 层再自行调 /upload/:id DELETE 收尾 MinIO + session 行。
  ipcMain.handle("http:upload:abort", async (_event, uploadId: string) => {
    const bucket = activeUploads.get(uploadId);
    if (!bucket || bucket.size === 0) return false;

    for (const runtime of bucket) {
      runtime.aborted = true;
      try {
        runtime.fileStream.destroy(new Error('UPLOAD_ABORTED'));
      } catch {
        // ignore
      }
      try {
        runtime.request.destroy(new Error('UPLOAD_ABORTED'));
      } catch {
        // ignore
      }
    }
    activeUploads.delete(uploadId);
    return true;
  });

  // 直传 MinIO：对 presigned PUT URL 流式 PUT 单个 part 的字节区间。返回 {status, etag, body}。
  ipcMain.handle("http:upload:presigned-put", async (
    event,
    args: {
      uploadId: string;
      partNumber: number;
      presignedUrl: string;
      filePath: string;
      byteOffset: number;
      byteLength: number;
      contentType?: string;
    },
  ) => {
    const { uploadId, partNumber, presignedUrl, filePath, byteOffset, byteLength, contentType } = args;

    if (!uploadId || !presignedUrl || !filePath) {
      throw new Error('uploadId / presignedUrl / filePath 必填');
    }
    if (!Number.isFinite(partNumber) || partNumber < 1) {
      throw new Error(`非法 partNumber: ${partNumber}`);
    }
    if (!Number.isFinite(byteOffset) || byteOffset < 0) {
      throw new Error(`非法 byteOffset: ${byteOffset}`);
    }
    if (!Number.isFinite(byteLength) || byteLength <= 0) {
      throw new Error(`非法 byteLength: ${byteLength}`);
    }

    let stat: fs.Stats;
    try {
      stat = fs.statSync(filePath);
    } catch (error) {
      throw new Error(`读取上传文件失败: ${filePath} (${String(error)})`);
    }
    if (!stat.isFile()) {
      throw new Error(`上传目标不是文件: ${filePath}`);
    }
    if (byteOffset + byteLength > stat.size) {
      throw new Error(`分片越界: offset=${byteOffset}, length=${byteLength}, fileSize=${stat.size}`);
    }

    return new Promise((resolve, reject) => {
      const parsedUrl = new URL(presignedUrl);
      const transport = parsedUrl.protocol === 'https:' ? https : http;

      const headers: Record<string, string> = {
        'Content-Length': String(byteLength),
      };
      if (contentType) {
        headers['Content-Type'] = contentType;
      }

      const request = transport.request({
        protocol: parsedUrl.protocol,
        hostname: parsedUrl.hostname,
        port: parsedUrl.port ? Number(parsedUrl.port) : undefined,
        path: `${parsedUrl.pathname}${parsedUrl.search}`,
        method: 'PUT',
        headers,
      });

      const fileStream = fs.createReadStream(filePath, {
        start: byteOffset,
        end: byteOffset + byteLength - 1,
        highWaterMark: 1024 * 1024,
      });

      const runtime: PresignedPutRuntime = {
        uploadId,
        partNumber,
        request,
        fileStream,
        sender: event.sender,
        totalBytes: byteLength,
        uploadedBytes: 0,
        startedAt: Date.now(),
        lastProgressAt: 0,
        aborted: false,
      };
      registerRuntime(runtime);

      let settled = false;
      const safeResolve = (payload: unknown) => {
        if (settled) return;
        settled = true;
        unregisterRuntime(runtime);
        resolve(payload);
      };
      const safeReject = (error: unknown) => {
        if (settled) return;
        settled = true;
        unregisterRuntime(runtime);
        reject(error);
      };

      let responseBody = '';
      request.on('response', (response: IncomingMessage) => {
        response.on('data', (chunk: Buffer) => {
          responseBody += chunk.toString();
        });
        response.on('end', () => {
          const status = response.statusCode || 0;
          // S3 协议 ETag 在响应头返回，去引号；single 模式有时 body 也会返回 XML，忽略即可。
          const rawEtag = (response.headers.etag || response.headers.ETag || '') as string;
          const etag = String(rawEtag).replace(/^"+|"+$/g, '');

          if (status >= 400) {
            safeReject(new Error(`分片上传失败: HTTP ${status} ${responseBody.slice(0, 200)}`));
            return;
          }

          // 强制最终 progress=100% 让 renderer 合并字节计数收敛。
          runtime.uploadedBytes = runtime.totalBytes;
          sendUploadProgress(runtime, true);

          safeResolve({ status, etag, body: responseBody });
        });
      });

      request.on('error', (err: Error) => {
        if (runtime.aborted) {
          safeReject(new Error('UPLOAD_ABORTED'));
          return;
        }
        try {
          fileStream.destroy(err);
        } catch {
          // ignore
        }
        safeReject(err);
      });

      fileStream.on('data', (chunk) => {
        if (runtime.aborted) return;
        runtime.uploadedBytes += chunk.length;
        sendUploadProgress(runtime);
      });

      fileStream.on('error', (err) => {
        if (runtime.aborted) {
          safeReject(new Error('UPLOAD_ABORTED'));
          return;
        }
        try {
          request.destroy(err as Error);
        } catch {
          // ignore
        }
        safeReject(err);
      });

      fileStream.pipe(request);
    });
  });
}
