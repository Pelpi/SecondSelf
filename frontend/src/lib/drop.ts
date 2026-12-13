// Drag-and-drop of files and whole folders, and the hand-off to the Ingestion Chamber.
// Dropped folders are walked with the File System entries API; each file keeps its relative
// path (relPath), so the importer records where it came from. Nothing is read or uploaded here.
import type { TowerKey } from "./api";

export type DroppedFile = File & { relPath?: string };

const readEntries = (dir: FileSystemDirectoryReader) =>
  new Promise<FileSystemEntry[]>((res, rej) => dir.readEntries(res, rej));
const fileOf = (entry: FileSystemFileEntry) => new Promise<File>((res, rej) => entry.file(res, rej));

async function walk(entry: FileSystemEntry, prefix: string, out: DroppedFile[], limit: number) {
  if (out.length >= limit) return;
  if (entry.isFile) {
    const f = (await fileOf(entry as FileSystemFileEntry)) as DroppedFile;
    f.relPath = prefix + f.name;
    out.push(f);
  } else if (entry.isDirectory) {
    const reader = (entry as FileSystemDirectoryEntry).createReader();
    for (;;) {                                   // readEntries returns at most ~100 entries per call
      const batch = await readEntries(reader);
      if (!batch.length) break;
      for (const e of batch) await walk(e, `${prefix}${entry.name}/`, out, limit);
    }
  }
}

/** Every file in a drop, folders included (up to `limit` files). */
export async function filesFromDrop(dt: DataTransfer, limit = 5000): Promise<DroppedFile[]> {
  const entries = Array.from(dt.items ?? []).map((i) => i.webkitGetAsEntry?.()).filter(Boolean) as FileSystemEntry[];
  if (!entries.length) return Array.from(dt.files);
  const out: DroppedFile[] = [];
  for (const e of entries) await walk(e, "", out, limit);
  return out;
}

export const hasFiles = (e: { dataTransfer: DataTransfer | null }) => !!e.dataTransfer && Array.from(e.dataTransfer.types).includes("Files");

// The page that receives a drop (home, a tower) hands the files to the Ingestion Chamber in memory.
let pending: { files: DroppedFile[]; tower: TowerKey | null } | null = null;
export function handOff(files: DroppedFile[], tower: TowerKey | null) { pending = { files, tower }; }
export function takeHandOff() { const p = pending; pending = null; return p; }
