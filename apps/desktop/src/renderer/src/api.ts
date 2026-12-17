import type { RpcResult } from "../../shared/types";

export class ApiError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "ApiError";
    this.code = code;
  }
}

export function unwrap<T>(r: RpcResult<T>): T {
  if (r.ok) return r.data;
  throw new ApiError(r.error.code, r.error.message);
}

export function errMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
