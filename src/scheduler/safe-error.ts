import { redactSensitiveText } from "../security/redact-error.js";

export function safeOperationalError(error: unknown, maxLength = 300): string {
  return redactSensitiveText(error, { maxLength });
}
