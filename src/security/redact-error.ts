const DB_URL_RE =
  /(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|redis(?:s)?|amqp(?:s)?):\/\/[^\s"'<>]+/gi;

const URL_USERINFO_RE =
  /\b(https?:\/\/)([^\s:@/"'<>]+:[^\s@/"'<>]+)@([^\s"'<>]+)/gi;

const URL_QUERY_SECRET_RE =
  /([?&](?:api_?key|apikey|key|token|access_?token|refresh_?token|session_?token|client_?secret|bot_?token|webhook_?secret|private_?key|x[-_]?api[-_]?key|authorization|secret|password|passwd|auth|signature|sig)=)[^&#\s"'<>]+/gi;

const BEARER_RE = /\bBearer\s+[A-Za-z0-9._\-~+/=]+/gi;
const BASIC_AUTH_RE =
  /\b(?:(Authorization\s*[:=]\s*)(?:Basic|Token)\s+[A-Za-z0-9._\-~+/=]+|(Basic)\s+(?:[A-Za-z0-9+/]{12,}={0,2}|[A-Za-z0-9+/]{6,}={1,2}))/gi;
const AUTH_HEADER_RE =
  /\b(x-goog-api-key|x-api-key|api-key|authorization)\s*([:=])\s*(?!Bearer\b|Basic\b|\[REDACTED\]|\[redacted)[^\s,;'"}\]]+/gi;

const API_KEY_OR_TOKEN_RE =
  /\b(?:AIza[0-9A-Za-z_-]{10,}|sk-or-[A-Za-z0-9._-]{6,}|sk-(?:ant|proj|svcacct|live|test)?-?[A-Za-z0-9._-]{10,}|re_[A-Za-z0-9_-]{10,}|tvly-[A-Za-z0-9_-]{8,}|gh[pousr]_[A-Za-z0-9_]{12,}|github_pat_[A-Za-z0-9_]{16,}|xox[baprs]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16})\b/g;

const TELEGRAM_BOT_TOKEN_RE = /(?:(?<=\bbot)|\b)\d{5,}:[A-Za-z0-9_-]{18,}\b/g;

const KV_SECRET_RE =
  /\b(password|passwd|pass|secret|api_?key|bot_?token|webhook_?secret|private_?key|client_?secret|signing_?secret|database_?url)\s*([:=])\s*(?!\[redacted)([^\s,;'"}\]]+)/gi;

function safelyExtractRawMessage(
  input: unknown,
  depth = 0,
  seen: WeakSet<object> = new WeakSet()
): string {
  if (input === null || input === undefined) return "unknown error";
  if (typeof input === "string") return input;
  if (typeof input === "object") {
    if (seen.has(input)) return "[circular error]";
    seen.add(input);
    let base = "";
    try {
      const maybeMsg = (input as { message?: unknown }).message;
      if (typeof maybeMsg === "string" && maybeMsg.length > 0) {
        base = maybeMsg;
      } else if (input instanceof Error && input.name) {
        base = input.name;
      }
    } catch {
      base = input instanceof Error ? "Error" : "unreadable error object";
    }
    if (depth < 3) {
      try {
        const cause = (input as { cause?: unknown }).cause;
        if (cause !== undefined && cause !== null) {
          const causeText = safelyExtractRawMessage(cause, depth + 1, seen);
          if (causeText && causeText !== "unknown error" && causeText !== base) {
            base = base ? `${base}; cause: ${causeText}` : causeText;
          }
        }
      } catch {
        // ignore throwing cause getter
      }
    }
    if (base) return base;
  }
  try {
    return String(input);
  } catch {
    return "unserializable error";
  }
}

export function redactSensitiveText(
  input: unknown,
  options: {
    maxLength?: number;
    knownSecrets?: readonly (string | null | undefined)[];
  } = {}
): string {
  const maxLength =
    typeof options.maxLength === "number" && Number.isFinite(options.maxLength) && options.maxLength > 0
      ? Math.floor(options.maxLength)
      : 250;

  let text = safelyExtractRawMessage(input);

  if (options.knownSecrets) {
    for (const secret of options.knownSecrets) {
      if (typeof secret === "string" && secret.length >= 4) {
        text = text.split(secret).join("[redacted-key]");
      }
    }
  }

  text = text
    .replace(DB_URL_RE, "[redacted-db-url]")
    .replace(URL_USERINFO_RE, "$1[redacted-credentials]@$3")
    .replace(URL_QUERY_SECRET_RE, "$1[redacted-key]")
    .replace(BEARER_RE, "Bearer [REDACTED]")
    .replace(BASIC_AUTH_RE, "$1[REDACTED]")
    .replace(AUTH_HEADER_RE, "$1$2[REDACTED]")
    .replace(TELEGRAM_BOT_TOKEN_RE, "[redacted-bot-token]")
    .replace(API_KEY_OR_TOKEN_RE, "[redacted-key]")
    .replace(KV_SECRET_RE, "$1$2[redacted-key]")
    .replace(/[\r\n\t]+/g, " ")
    .trim();

  if (!text) return "unknown error";
  return text.slice(0, maxLength);
}

export function redactDiagnosticError(
  error: unknown,
  options: {
    maxLength?: number;
    knownSecrets?: readonly (string | null | undefined)[];
  } = {}
): string {
  let name = "Error";
  if (error instanceof Error) {
    try {
      if (typeof error.name === "string" && error.name.trim()) {
        name = error.name.replace(/[\r\n\t]+/g, " ").trim().slice(0, 60);
      }
    } catch {
      name = "Error";
    }
  }
  const maxMsgLength = options.maxLength ?? 200;
  const redacted = redactSensitiveText(error, {
    maxLength: maxMsgLength,
    knownSecrets: options.knownSecrets,
  });
  return `${name}: ${redacted}`;
}

export function redactErrorSummary(
  summary: unknown,
  options: {
    maxLength?: number;
    knownSecrets?: readonly (string | null | undefined)[];
  } = {}
): string | null {
  if (summary === null || summary === undefined) return null;
  if (typeof summary === "string" && summary.trim().length === 0) return null;
  return redactSensitiveText(summary, {
    maxLength: options.maxLength ?? 300,
    knownSecrets: options.knownSecrets,
  });
}
