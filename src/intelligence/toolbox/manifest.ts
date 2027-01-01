import { readFile, realpath } from "node:fs/promises";
import { isAbsolute, relative, resolve } from "node:path";
import { z } from "zod";
import { redactSensitiveText } from "../../security/redact-error.js";

export const toolboxAssetTypeSchema = z.enum([
  "prompt",
  "reference",
  "template",
  "schema",
  "script",
  "guide",
  "evaluation",
]);

export const toolboxAssetStatusSchema = z.enum([
  "approved",
  "draft",
  "deprecated",
  "rejected",
]);

export const toolboxAssetSchema = z.object({
  id: z.string().min(2).max(80).regex(/^[a-z0-9-]+$/),
  path: z.string().min(1).max(200),
  type: toolboxAssetTypeSchema,
  version: z.string().regex(/^\d+\.\d+\.\d+$/),
  description: z.string().min(1).max(400),
  playbooks: z.array(z.string().min(2).max(80)).min(1),
  status: toolboxAssetStatusSchema,
});

export const toolboxManifestSchema = z.object({
  version: z.string().regex(/^\d+\.\d+\.\d+$/),
  assets: z.array(toolboxAssetSchema),
});

export type ToolboxAsset = z.infer<typeof toolboxAssetSchema>;
export type ToolboxManifest = z.infer<typeof toolboxManifestSchema>;

export function resolveSafeAssetPath(toolboxRoot: string, relativePath: string): string {
  if (!relativePath || isAbsolute(relativePath) || relativePath.includes("\0")) {
    throw new Error(`Invalid toolbox asset path: "${relativePath}"`);
  }
  const normalizedRoot = resolve(toolboxRoot);
  const candidate = resolve(normalizedRoot, relativePath);
  const rel = relative(normalizedRoot, candidate);
  if (rel.startsWith("..") || isAbsolute(rel) || rel === "") {
    throw new Error(`Toolbox asset path escapes toolbox root: "${relativePath}"`);
  }
  return candidate;
}

export async function loadToolboxManifest(
  toolboxRoot: string = resolve(process.cwd(), "toolbox")
): Promise<ToolboxManifest> {
  const manifestPath = resolveSafeAssetPath(toolboxRoot, "manifest.json");
  const raw = await readFile(manifestPath, "utf8");
  const parsed = toolboxManifestSchema.safeParse(JSON.parse(raw));
  if (!parsed.success) {
    throw new Error(`Invalid toolbox manifest: ${parsed.error.issues.map((i) => i.message).join("; ")}`);
  }

  const seenIds = new Set<string>();
  for (const asset of parsed.data.assets) {
    if (seenIds.has(asset.id)) {
      throw new Error(`Duplicate toolbox asset ID: "${asset.id}"`);
    }
    seenIds.add(asset.id);
    // Validate safe path statically even before touching disk.
    resolveSafeAssetPath(toolboxRoot, asset.path);
  }
  return parsed.data;
}

export async function validateToolboxAssetForPlaybook(options: {
  assetId: string;
  playbookId: string;
  manifest?: ToolboxManifest;
  toolboxRoot?: string;
}): Promise<{ ok: true; asset: ToolboxAsset; resolvedPath: string } | { ok: false; error: string }> {
  const root = options.toolboxRoot ?? resolve(process.cwd(), "toolbox");
  const manifest = options.manifest ?? (await loadToolboxManifest(root));
  const asset = manifest.assets.find((item) => item.id === options.assetId);

  if (!asset) {
    return { ok: false, error: `Toolbox asset "${options.assetId}" is not registered in manifest.json` };
  }
  if (asset.status !== "approved") {
    return { ok: false, error: `Toolbox asset "${asset.id}" has status "${asset.status}" (must be "approved")` };
  }
  if (!asset.playbooks.includes(options.playbookId)) {
    return {
      ok: false,
      error: `Toolbox asset "${asset.id}" is not approved for playbook "${options.playbookId}"`,
    };
  }

  let resolvedPath: string;
  try {
    resolvedPath = resolveSafeAssetPath(root, asset.path);
    const rootReal = await realpath(root);
    const fileReal = await realpath(resolvedPath);
    const relReal = relative(rootReal, fileReal);
    if (relReal.startsWith("..") || isAbsolute(relReal)) {
      return { ok: false, error: `Toolbox asset "${asset.id}" resolves outside toolbox root` };
    }
  } catch (err) {
    return {
      ok: false,
      error: `Toolbox asset "${asset.id}" is missing or unreadable: ${redactSensitiveText(err, { maxLength: 180 })}`,
    };
  }

  return { ok: true, asset, resolvedPath };
}
