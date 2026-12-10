// Commercial asset protection. The paid kit and other owner-held publication files must never reach the public
// repository or the static output. This is a structural guard: it rejects document and archive formats outright,
// because the site has no reason to serve them. It does not prove that no restricted text was pasted into source.
import { readdir } from 'node:fs/promises';
import { join, relative } from 'node:path';
export const RESTRICTED_EXTENSIONS = Object.freeze(['.pdf', '.doc', '.docx', '.odt', '.rtf', '.pages', '.epub', '.mobi', '.zip', '.7z', '.rar', '.xlsx', '.pptx']);
export const RESTRICTED_DIRECTORIES = Object.freeze(['owner-held', 'private']);
export function restrictedPath(path) {
  const lower = path.toLowerCase().replaceAll('\\', '/');
  return RESTRICTED_EXTENSIONS.some(ext => lower.endsWith(ext)) || lower.split('/').some(part => RESTRICTED_DIRECTORIES.includes(part));
}
export async function findRestricted(dir) {
  const found = [];
  async function walk(current) {
    for (const entry of await readdir(current, { withFileTypes: true })) {
      const full = join(current, entry.name);
      if (entry.isDirectory()) { if (RESTRICTED_DIRECTORIES.includes(entry.name.toLowerCase())) found.push(relative(dir, full)); else await walk(full); }
      else if (restrictedPath(entry.name)) found.push(relative(dir, full));
    }
  }
  await walk(dir);
  return found;
}
