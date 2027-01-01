import { R2_STATUS } from "./constants.js";
import type {
  BlobStore,
  EmbeddingIndex,
  OriginalDocumentStore,
  TranscriptionAdapter,
} from "./contracts.js";

export type AdapterErrorCode =
  | "r2_disabled"
  | "missing_credentials"
  | "not_configured"
  | "provider_unavailable"
  | "silent_fallback_blocked";

/**
 * Controlled error thrown whenever an optional or disabled Document Intelligence adapter
 * is invoked without valid configuration or under a zero-cost disablement policy.
 * Never falls back silently to another provider.
 */
export class AdapterConfigurationError extends Error {
  readonly adapter: string;
  readonly code: AdapterErrorCode;

  constructor(adapter: string, code: AdapterErrorCode, message: string) {
    super(message);
    this.name = "AdapterConfigurationError";
    this.adapter = adapter;
    this.code = code;
  }
}

/**
 * Disabled Cloudflare R2 implementation enforcing:
 *   R2_STATUS = DISABLED_PENDING_ZERO_COST_VERIFICATION
 * All operations fail loudly without touching external networks or requiring credentials.
 */
export class DisabledR2BlobStore implements BlobStore {
  readonly backendName = "r2" as const;
  readonly status = R2_STATUS;

  isEnabled(): boolean {
    return false;
  }

  private refuse(operation: string): never {
    throw new AdapterConfigurationError(
      "r2",
      "r2_disabled",
      `Cloudflare R2 storage is disabled (${R2_STATUS}); cannot execute "${operation}". No fallback provider was selected automatically.`
    );
  }

  async put(_params: Parameters<BlobStore["put"]>[0]): Promise<{ key: string; byteSize: number; sha256: string }> {
    return this.refuse("put");
  }

  async get(_params: Parameters<BlobStore["get"]>[0]): Promise<Uint8Array | null> {
    return this.refuse("get");
  }

  async delete(_params: Parameters<BlobStore["delete"]>[0]): Promise<{ deleted: boolean }> {
    return this.refuse("delete");
  }

  async exists(_params: Parameters<BlobStore["exists"]>[0]): Promise<boolean> {
    return this.refuse("exists");
  }
}

/**
 * Validates that a BlobStore may be activated under the current zero-cost policy.
 * Prevents any runtime path from silently activating Cloudflare R2 or substituting another backend.
 */
export function resolveActiveBlobStore(candidate?: BlobStore | null): BlobStore {
  if (!candidate) {
    throw new AdapterConfigurationError(
      "blob_store",
      "not_configured",
      "No active BlobStore is configured. Cloudflare R2 remains disabled pending zero-cost verification."
    );
  }
  if (candidate.backendName === "r2") {
    throw new AdapterConfigurationError(
      "r2",
      "r2_disabled",
      `Cloudflare R2 cannot be activated (${R2_STATUS}).`
    );
  }
  if (!candidate.isEnabled()) {
    throw new AdapterConfigurationError(
      candidate.backendName,
      "provider_unavailable",
      `BlobStore "${candidate.backendName}" is disabled or unavailable.`
    );
  }
  return candidate;
}

/**
 * Controlled placeholder Google Drive adapter used until owner OAuth setup is approved
 * and K1+ Drive upload implementation begins. Never makes outbound API calls.
 */
export function createUnconfiguredGoogleDriveStore(
  reason = "Google Drive OAuth credentials are not configured yet (no upload performed)."
): OriginalDocumentStore {
  const fail = (operation: string): never => {
    throw new AdapterConfigurationError(
      "google_drive",
      "missing_credentials",
      `Google Drive adapter unavailable for "${operation}": ${reason}`
    );
  };
  return {
    providerName: "google_drive",
    isConfigured: () => false,
    uploadOriginal: async () => fail("uploadOriginal"),
    downloadOriginal: async () => fail("downloadOriginal"),
    trashOriginal: async () => fail("trashOriginal"),
  };
}

/**
 * Controlled unavailable transcription adapter (e.g., before TinyASR is evaluated in K2).
 * Returns { ok: false, unavailable: true } without contacting any external provider.
 */
export function createUnavailableTranscriptionAdapter(
  engineName = "none",
  reason = "No local transcription engine is configured yet."
): TranscriptionAdapter {
  return {
    engineName,
    isAvailable: () => false,
    transcribe: async () => ({
      ok: false,
      unavailable: true,
      reason,
    }),
  };
}

/**
 * Controlled unconfigured embedding index placeholder prior to K4 pgvector rollout.
 * Never contacts external embedding APIs.
 */
export function createUnconfiguredEmbeddingIndex(
  modelId = "unconfigured",
  dimensions = 768
): EmbeddingIndex {
  const fail = (operation: string): never => {
    throw new AdapterConfigurationError(
      "pgvector",
      "not_configured",
      `Embedding index (${modelId}, ${dimensions}d) is not configured for "${operation}".`
    );
  };
  return {
    providerName: "pgvector",
    modelId,
    dimensions,
    isConfigured: () => false,
    upsert: async () => fail("upsert"),
    search: async () => fail("search"),
  };
}
