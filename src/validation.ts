import { SportmonksToolError } from "./tool.js";

export function requireNonEmptyString(value: unknown, fieldName: string) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new SportmonksToolError(
      "validation_error",
      `The '${fieldName}' field is required and must be a non-empty string.`,
      `Call the tool again with '${fieldName}' set to a non-empty string value.`,
    );
  }

  return value.trim();
}

export function requirePositiveInteger(value: unknown, fieldName: string) {
  const numericValue =
    typeof value === "number"
      ? value
      : typeof value === "string" && value.trim() !== ""
        ? Number(value)
        : Number.NaN;

  if (!Number.isSafeInteger(numericValue) || numericValue <= 0) {
    throw new SportmonksToolError(
      "validation_error",
      `The '${fieldName}' field must be a positive integer.`,
      `Call the tool again with '${fieldName}' set to a positive integer such as 501 or 19735.`,
    );
  }

  return numericValue;
}

export function requireEnumValue<T extends string>(
  value: unknown,
  fieldName: string,
  allowedValues: readonly T[],
  defaultValue?: T,
) {
  if (value === undefined && defaultValue !== undefined) {
    return defaultValue;
  }

  if (typeof value !== "string") {
    throw new SportmonksToolError(
      "validation_error",
      `The '${fieldName}' field must be one of: ${allowedValues.join(", ")}.`,
      `Call the tool again with '${fieldName}' set to one of: ${allowedValues.join(", ")}.`,
    );
  }

  const normalizedValue = value.trim().toLowerCase() as T;
  if (!allowedValues.includes(normalizedValue)) {
    throw new SportmonksToolError(
      "validation_error",
      `Invalid '${fieldName}' value. Expected one of: ${allowedValues.join(", ")}.`,
      `Call the tool again with '${fieldName}' set to one of: ${allowedValues.join(", ")}.`,
    );
  }

  return normalizedValue;
}

export function requireOptionalPositiveInteger(value: unknown, fieldName: string) {
  if (value === undefined || value === null || value === "") {
    return undefined;
  }

  return requirePositiveInteger(value, fieldName);
}

export function requirePositiveIntegerWithMaximum(
  value: unknown,
  fieldName: string,
  defaultValue: number,
  maximumValue: number,
) {
  const normalizedValue =
    value === undefined || value === null || value === ""
      ? defaultValue
      : requirePositiveInteger(value, fieldName);

  if (normalizedValue > maximumValue) {
    throw new SportmonksToolError(
      "validation_error",
      `The '${fieldName}' field must be less than or equal to ${maximumValue}.`,
      `Call the tool again with '${fieldName}' set to a positive integer between 1 and ${maximumValue}.`,
    );
  }

  return normalizedValue;
}

export function requireEnumArray<T extends string>(
  value: unknown,
  fieldName: string,
  allowedValues: readonly T[],
) {
  if (value === undefined) {
    return [] as T[];
  }

  if (!Array.isArray(value)) {
    throw new SportmonksToolError(
      "validation_error",
      `The '${fieldName}' field must be an array containing only: ${allowedValues.join(", ")}.`,
      `Call the tool again with '${fieldName}' as an array, for example ['${allowedValues[0]}'].`,
    );
  }

  const normalizedValues = value.map((entry) =>
    requireEnumValue(entry, fieldName, allowedValues),
  );

  return [...new Set(normalizedValues)];
}

export function toSnakeCaseKey(value: string | null) {
  const normalized = (value ?? "unknown").toLowerCase().replace(/[^a-z0-9]+/g, "_");
  return normalized.replace(/^_+|_+$/g, "") || "unknown";
}

export function requireOptionalStatTypes(value: unknown, fieldName: string) {
  if (value === undefined || value === null) {
    return undefined;
  }

  if (!Array.isArray(value) || value.length === 0) {
    throw new SportmonksToolError(
      "validation_error",
      `The '${fieldName}' field must be a non-empty array of stat type names.`,
      `Call the tool again with '${fieldName}' as an array such as ['goals', 'assists'], or omit it to use the defaults.`,
    );
  }

  // Accept any human spelling ("Shots On Target", "shots-on-target") and
  // normalize to the snake_case key format the stats object uses.
  const normalized = value.map((entry, index) => {
    if (typeof entry !== "string" || entry.trim() === "") {
      throw new SportmonksToolError(
        "validation_error",
        `The '${fieldName}' entry at index ${index} must be a non-empty string.`,
        `Call the tool again with '${fieldName}' containing only non-empty stat type names such as 'goals'.`,
      );
    }
    return toSnakeCaseKey(entry);
  });

  return [...new Set(normalized)];
}

export function requireOptionalPositiveIntegerArray(value: unknown, fieldName: string) {
  if (value === undefined || value === null) {
    return undefined;
  }

  if (!Array.isArray(value) || value.length === 0) {
    throw new SportmonksToolError(
      "validation_error",
      `The '${fieldName}' field must be a non-empty array of positive integers.`,
      `Call the tool again with '${fieldName}' as an array such as [154421, 96353], or omit it.`,
    );
  }

  const normalized = value.map((entry, index) => {
    const numericValue =
      typeof entry === "number"
        ? entry
        : typeof entry === "string" && entry.trim() !== ""
          ? Number(entry)
          : Number.NaN;
    if (!Number.isSafeInteger(numericValue) || numericValue <= 0) {
      throw new SportmonksToolError(
        "validation_error",
        `The '${fieldName}' entry at index ${index} must be a positive integer.`,
        `Call the tool again with '${fieldName}' containing only positive integers.`,
      );
    }
    return numericValue;
  });

  return [...new Set(normalized)];
}

export function requireDateString(value: unknown, fieldName: string) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value.trim())) {
    throw new SportmonksToolError(
      "validation_error",
      `The '${fieldName}' field must be a date in YYYY-MM-DD format.`,
      `Call the tool again with '${fieldName}' set to a date such as '2026-01-31'.`,
    );
  }

  const trimmed = value.trim();
  const parsed = new Date(`${trimmed}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== trimmed) {
    throw new SportmonksToolError(
      "validation_error",
      `The '${fieldName}' value is not a valid calendar date.`,
      `Call the tool again with '${fieldName}' set to a real date such as '2026-01-31'.`,
    );
  }

  return trimmed;
}

// API3 enforces a maximum offset for page-based requests.
export const MAX_PAGE_OFFSET = 20_000;

export function requirePageOffset(page: number, limit: number) {
  if ((page - 1) * limit > MAX_PAGE_OFFSET) {
    throw new SportmonksToolError("validation_error", "Page exceeds the supported offset.",
      "Use an earlier page or narrow the request.");
  }
}
