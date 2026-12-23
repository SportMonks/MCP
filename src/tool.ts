import { z } from "zod";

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

export function readOnlyTool<T extends z.ZodRawShape>(
  name: string,
  description: string,
  input: z.ZodObject<T>,
  run: (args: z.output<z.ZodObject<T>>) => Promise<unknown>,
): ToolDefinition {
  const strict = input.strict();
  const { $schema, ...schema } = z.toJSONSchema(strict, { target: "draft-7", io: "input" });
  return {
    name,
    description,
    inputSchema: {
      ...schema,
      type: "object",
      properties: schema.properties ?? {},
      required: schema.required ?? [],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
    async handler(args) {
      const parsed = strict.safeParse(args);
      if (!parsed.success) {
        const field = parsed.error.issues[0]?.path[0];
        const known = typeof field === "string" && Object.hasOwn(input.shape, field);
        throw new SportmonksToolError(
          "validation_error",
          known ? `Invalid or missing ${field}.` : "Unexpected tool arguments.",
          `Use only the fields listed for ${name}. Never supply credentials in tool arguments.`,
        );
      }
      return jsonResponse(await run(parsed.data));
    },
  };
}
