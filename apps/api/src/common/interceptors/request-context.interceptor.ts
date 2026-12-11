import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from "@nestjs/common";
import type { Request, Response } from "express";
import { randomUUID } from "node:crypto";
import { Observable } from "rxjs";

import { JsonLogger } from "../logger/json.logger";

/**
 * Gives every request an id (`x-request-id`), echoes it back, and emits one
 * structured line with method, path, status and duration.
 */
@Injectable()
export class RequestContextInterceptor implements NestInterceptor {
  private readonly logger = new JsonLogger("http");

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== "http") {
      return next.handle();
    }

    const http = context.switchToHttp();
    const request = http.getRequest<Request>();
    const response = http.getResponse<Response>();

    const requestId = (request.headers["x-request-id"] as string | undefined) ?? randomUUID();

    request.headers["x-request-id"] = requestId;
    response.setHeader("x-request-id", requestId);

    const startedAt = process.hrtime.bigint();

    return new Observable((subscriber) => {
      const subscription = next.handle().subscribe({
        next: (value) => subscriber.next(value),
        error: (error) => {
          this.logLine(request, response, startedAt, error);
          subscriber.error(error);
        },
        complete: () => {
          this.logLine(request, response, startedAt);
          subscriber.complete();
        },
      });

      return () => subscription.unsubscribe();
    });
  }

  private logLine(request: Request, response: Response, startedAt: bigint, error?: unknown) {
    const durationMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;
    const status = error
      ? response.statusCode >= 400
        ? response.statusCode
        : 500
      : response.statusCode;

    const line = {
      requestId: request.headers["x-request-id"],
      method: request.method,
      path: request.originalUrl.split("?")[0],
      status,
      durationMs: Math.round(durationMs * 10) / 10,
    };

    if (status >= 500) {
      this.logger.error("request failed", line, error);
    } else if (status >= 400) {
      this.logger.warn("request rejected", line);
    } else {
      this.logger.log("request", line);
    }
  }
}
