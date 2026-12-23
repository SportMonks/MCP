type ToolErrorKind =
  | "authentication_error"
  | "not_found"
  | "rate_limit_error"
  | "tool_error"
  | "upstream_error"
  | "validation_error";

export type ToolResponse = {
  content: Array<{ type: "text"; text: string }>;
  isError?: boolean;
};

export interface ToolDefinition {
  name: string;
  description: string;
  inputSchema: {
    type: "object";
    properties: Record<string, unknown>;
    required: string[];
    additionalProperties?: boolean;
  };
  annotations?: { readOnlyHint: true };
  handler(args: Record<string, unknown>): Promise<ToolResponse>;
}

export interface RateLimitInfo {
  retry_after_seconds?: number;
  reset_at?: number;
  reason?: "BUFFER_SUSPENDED";
}

export class SportmonksToolError extends Error {
  constructor(
    public kind: ToolErrorKind,
    message: string,
    public howToFix: string,
    public apiCode?: number,
    public rateLimit?: RateLimitInfo,
  ) {
    super(message);
    this.name = "SportmonksToolError";
  }
}

export function jsonResponse(data: unknown): ToolResponse {
  return {
    content: [{ type: "text", text: JSON.stringify(data) }],
  };
}

export function secondsHeader(headers: Headers, name: string) {
  const value = headers.get(name);
  if (!value || !/^\d{1,16}$/.test(value)) return undefined;
  const seconds = Number(value);
  return Number.isSafeInteger(seconds) ? seconds : undefined;
}
