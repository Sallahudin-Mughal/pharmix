import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from "@nestjs/common";
import { toJsonSafe } from "@pharmix/shared";
import { map, type Observable } from "rxjs";

/**
 * Money crosses the API boundary as `number` (see packages/shared/src/json.ts).
 * Every response body goes through this interceptor, so a `BigInt` can never
 * reach `res.json()` and crash it.
 */
@Injectable()
export class BigIntInterceptor implements NestInterceptor {
  intercept(_context: ExecutionContext, next: CallHandler): Observable<unknown> {
    return next.handle().pipe(map((data) => toJsonSafe(data)));
  }
}
