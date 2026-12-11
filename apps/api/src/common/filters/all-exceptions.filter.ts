import {
  Catch,
  HttpException,
  HttpStatus,
  type ArgumentsHost,
  type ExceptionFilter,
} from "@nestjs/common";
import type { Request, Response } from "express";

import { JsonLogger } from "../logger/json.logger";

/**
 * Single error shape for the whole API:
 * { statusCode, code, message, requestId, timestamp, path }
 *
 * Never leaks a Prisma error message or a stack trace to the client.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new JsonLogger("exception");

  catch(exception: unknown, host: ArgumentsHost) {
    const http = host.switchToHttp();
    const response = http.getResponse<Response>();
    const request = http.getRequest<Request>();
    const requestId = request.headers["x-request-id"] as string | undefined;

    const isHttp = exception instanceof HttpException;
    const status = isHttp ? exception.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;

    const payload = isHttp ? exception.getResponse() : undefined;
    const message = isHttp
      ? typeof payload === "string"
        ? payload
        : ((payload as { message?: string | string[] })?.message ?? exception.message)
      : "Internal server error";

    if (status >= 500) {
      this.logger.error("unhandled exception", { requestId, path: request.originalUrl }, exception);
    }

    response.status(status).json({
      statusCode: status,
      code: isHttp ? exception.name : "INTERNAL_ERROR",
      message,
      requestId,
      timestamp: new Date().toISOString(),
      path: request.originalUrl.split("?")[0],
    });
  }
}
