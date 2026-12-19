import type { NextResponse } from "next/server";
import type { ApiKeyRecord, ApiScope } from "../api-keys";

export interface ApiContext {
  request: Request;
  url: URL;
  method: string;
  params: Record<string, string>;
  query: URLSearchParams;
  body: Record<string, unknown>;
  key: ApiKeyRecord | null;
  origin: string;
}

export type ApiHandler = (ctx: ApiContext) => Promise<NextResponse>;

export interface ApiRouteDef {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  path: string;
  tag: string;
  summary: string;
  description?: string;
  scope: ApiScope | "public";
  handler: ApiHandler;
}
