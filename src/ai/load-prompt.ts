import { readFile } from "node:fs/promises";
import { join } from "node:path";

export type LoadedPrompt = { id: string; version: number; text: string };

export async function loadPrompt(
  name: string,
  values: Record<string, string> = {},
  folder: string = "tasks"
): Promise<LoadedPrompt> {
  const file = join(process.cwd(), "prompts", folder, `${name}.md`);
  const raw = await readFile(file, "utf8");

  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);
  if (!match) throw new Error(`Prompt "${name}" is missing its --- header`);

  const version = Number((match[1] ?? "").match(/version:\s*(\d+)/)?.[1]);
  if (!version) throw new Error(`Prompt "${name}" has no version number`);

  let text = match[2] ?? "";
  for (const [key, value] of Object.entries(values)) {
    text = text.replaceAll(`{{${key}}}`, value);
  }

  return { id: name, version, text: text.trim() };
}