import { plainToInstance, type ClassConstructor } from "class-transformer";
import { validateSync, isUUID } from "class-validator";
import type { Upload } from "./modules/pos/prescriptions";
import { BadRequestException, type Request, type Response } from "./common/runtime";
export type Query = Record<string, string | string[]>;
export interface Route {
  method: string;
  path: string;
  public?: boolean;
  permissions?: string[];
  status?: number;
  upload?: boolean;
  run(ctx: {
    params: Record<string, string>;
    query: Query;
    body: unknown;
    request: Request;
    response: Response;
    file?: Upload;
  }): unknown;
}
export function dto<T extends object>(type: ClassConstructor<T>, body: unknown) {
  if (body != null && (typeof body !== "object" || Array.isArray(body)))
    throw new BadRequestException("Invalid request body");
  const instance = plainToInstance(type, body ?? {});
  const errors = validateSync(instance, { whitelist: true, forbidNonWhitelisted: true });
  if (errors.length)
    throw new BadRequestException(errors.flatMap((e) => Object.values(e.constraints ?? {})));
  return instance;
}
export function uuid(value: string) {
  if (!isUUID(value)) throw new BadRequestException("Validation failed (uuid is expected)");
  return value;
}
export function queryValue(query: Query, key: string) {
  const value = query[key];
  if (Array.isArray(value)) throw new BadRequestException("Invalid query parameter");
  return value;
}
