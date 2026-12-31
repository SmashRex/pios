import { readFile, realpath } from "node:fs/promises";
import { isAbsolute, relative, resolve } from "node:path";
import { loadToolboxManifest, validateToolboxAssetForPlaybook, type ToolboxManifest } from "../toolbox/manifest.js";
import { getRegisteredPlaybook, PLAYBOOK_REGISTRY } from "./registry.js";
import {
  playbookFrontmatterSchema,
  type LoadedPlaybook,
  type PlaybookFrontmatter,
  type PlaybookRegistryEntry,
} from "./types.js";

function parseSimpleFrontmatter(raw: string): { meta: Record<string, unknown>; body: string } | null {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/.exec(raw);
  if (!match) return null;

  const lines = match[1]!.split(/\r?\n/);
  const meta: Record<string, unknown> = {};
  let currentListKey: string | null = null;

  for (const line of lines) {
    if (!line.trim() || line.trim().startsWith("#")) continue;

    const listMatch = /^\s*-\s+(.+)$/.exec(line);
    if (listMatch && currentListKey) {
      const existing = Array.isArray(meta[currentListKey]) ? (meta[currentListKey] as string[]) : [];
      existing.push(listMatch[1]!.trim().replace(/^["']|["']$/g, ""));
      meta[currentListKey] = existing;
      continue;
    }

    const kvMatch = /^([a-zA-Z0-9_-]+):\s*(.*)$/.exec(line);
    if (!kvMatch) {
      throw new Error(`Malformed frontmatter line: "${line}"`);
    }
    const key = kvMatch[1]!;
    const value = kvMatch[2]!.trim();
    if (!value) {
      meta[key] = [];
      currentListKey = key;
    } else if (value === "[]") {
      meta[key] = [];
      currentListKey = null;
    } else {
      meta[key] = value.replace(/^["']|["']$/g, "");
      currentListKey = null;
    }
  }

  return { meta, body: match[2]!.trim() };
}

export function resolveSafePlaybookPath(playbooksRoot: string, relativePath: string): string {
  if (!relativePath || isAbsolute(relativePath) || relativePath.includes("\0")) {
    throw new Error(`Invalid playbook path: "${relativePath}"`);
  }
  const normalizedRoot = resolve(playbooksRoot);
  const candidate = resolve(normalizedRoot, relativePath);
  const rel = relative(normalizedRoot, candidate);
  if (rel.startsWith("..") || isAbsolute(rel) || rel === "" || !rel.endsWith(".md")) {
    throw new Error(`Playbook path escapes playbooks root or is not Markdown: "${relativePath}"`);
  }
  return candidate;
}

export async function loadPlaybook(
  playbookId: string,
  options: {
    registry?: readonly PlaybookRegistryEntry[];
    playbooksRoot?: string;
    toolboxRoot?: string;
    toolboxManifest?: ToolboxManifest;
    validateAssets?: boolean;
  } = {}
): Promise<LoadedPlaybook> {
  const entry = getRegisteredPlaybook(playbookId, options.registry ?? PLAYBOOK_REGISTRY);
  if (!entry) {
    throw new Error(`Unregistered playbook ID: "${playbookId}"`);
  }

  const playbooksRoot = options.playbooksRoot ?? resolve(process.cwd(), "playbooks");
  const toolboxRoot = options.toolboxRoot ?? resolve(process.cwd(), "toolbox");
  const filePath = resolveSafePlaybookPath(playbooksRoot, entry.relativePath);

  const rootReal = await realpath(playbooksRoot);
  const fileReal = await realpath(filePath);
  const relReal = relative(rootReal, fileReal);
  if (relReal.startsWith("..") || isAbsolute(relReal)) {
    throw new Error(`Playbook "${playbookId}" resolves outside playbooks root`);
  }

  const raw = await readFile(filePath, "utf8");
  const parsedDoc = parseSimpleFrontmatter(raw);
  if (!parsedDoc) {
    throw new Error(`Playbook "${playbookId}" is missing valid YAML frontmatter`);
  }

  const parsedMeta = playbookFrontmatterSchema.safeParse(parsedDoc.meta);
  if (!parsedMeta.success) {
    throw new Error(
      `Playbook "${playbookId}" has invalid metadata: ${parsedMeta.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`
    );
  }

  const sameStringSet = (a: readonly string[], b: readonly string[]) => {
    if (a.length !== b.length) return false;
    const setA = new Set(a);
    return b.every((item) => setA.has(item));
  };

  const frontmatter: PlaybookFrontmatter = parsedMeta.data;
  if (frontmatter.id !== entry.id) {
    throw new Error(`Playbook ID mismatch: registry has "${entry.id}", file has "${frontmatter.id}"`);
  }
  if (frontmatter.name.trim() !== entry.name.trim()) {
    throw new Error(`Playbook name mismatch for "${entry.id}": registry has "${entry.name}", file has "${frontmatter.name}"`);
  }
  if (frontmatter.status !== entry.status) {
    throw new Error(
      `Playbook status mismatch for "${entry.id}": registry has "${entry.status}", file has "${frontmatter.status}"`
    );
  }
  if (frontmatter.version !== entry.version) {
    throw new Error(
      `Playbook version mismatch for "${entry.id}": registry has "${entry.version}", file has "${frontmatter.version}"`
    );
  }
  if (frontmatter.description.trim() !== entry.description.trim()) {
    throw new Error(
      `Playbook description mismatch for "${entry.id}": registry and frontmatter differ`
    );
  }
  if (!sameStringSet(frontmatter.intents, entry.intents)) {
    throw new Error(
      `Playbook intents mismatch for "${entry.id}": registry has [${entry.intents.join(", ")}], file has [${frontmatter.intents.join(", ")}]`
    );
  }
  if (
    frontmatter.requiredCapabilities !== undefined &&
    !sameStringSet(frontmatter.requiredCapabilities, entry.requiredCapabilities)
  ) {
    throw new Error(
      `Playbook requiredCapabilities mismatch for "${entry.id}": registry has [${entry.requiredCapabilities.join(", ")}], file has [${frontmatter.requiredCapabilities.join(", ")}]`
    );
  }
  if (
    frontmatter.toolboxAssets !== undefined &&
    !sameStringSet(frontmatter.toolboxAssets, entry.toolboxAssetIds)
  ) {
    throw new Error(
      `Playbook toolboxAssets mismatch for "${entry.id}": registry has [${entry.toolboxAssetIds.join(", ")}], file has [${frontmatter.toolboxAssets.join(", ")}]`
    );
  }
  if (
    frontmatter.qualityChecks !== undefined &&
    !sameStringSet(frontmatter.qualityChecks, entry.qualityCheckIds)
  ) {
    throw new Error(
      `Playbook qualityChecks mismatch for "${entry.id}": registry has [${entry.qualityCheckIds.join(", ")}], file has [${frontmatter.qualityChecks.join(", ")}]`
    );
  }
  if (
    frontmatter.requiresOwnerApprovalFor !== undefined &&
    !sameStringSet(frontmatter.requiresOwnerApprovalFor, entry.requiresOwnerApprovalFor)
  ) {
    throw new Error(
      `Playbook requiresOwnerApprovalFor mismatch for "${entry.id}": registry has [${entry.requiresOwnerApprovalFor.join(", ")}], file has [${frontmatter.requiresOwnerApprovalFor.join(", ")}]`
    );
  }
  if (parsedDoc.body.length === 0) {
    throw new Error(`Playbook "${entry.id}" has an empty instruction body`);
  }

  const validatedAssets: string[] = [];
  if (options.validateAssets !== false && entry.toolboxAssetIds.length > 0) {
    const manifest = options.toolboxManifest ?? (await loadToolboxManifest(toolboxRoot));
    for (const assetId of entry.toolboxAssetIds) {
      const check = await validateToolboxAssetForPlaybook({
        assetId,
        playbookId: entry.id,
        manifest,
        toolboxRoot,
      });
      if (!check.ok) {
        throw new Error(check.error);
      }
      validatedAssets.push(assetId);
    }
  }

  return {
    registry: entry,
    frontmatter,
    body: parsedDoc.body,
    filePath,
    validatedAssets,
  };
}
