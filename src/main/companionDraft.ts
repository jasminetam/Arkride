import { basename, isAbsolute } from 'node:path';
import type { CompanionDraft } from '../shared/companion.ts';

export function companionDraft(text: unknown, paths: unknown, sessionId: unknown): CompanionDraft {
  if (typeof text !== 'string' || text.length > 65536 || text.includes('\0') || !Array.isArray(paths) || paths.length > 32 || (!text.trim() && !paths.length))
    throw new Error('Enter a message or drop up to 32 files.');
  if (sessionId !== undefined && (typeof sessionId !== 'string' || !sessionId)) throw new Error('Invalid session.');
  const files = Array.from(new Set(paths), path => {
    if (typeof path !== 'string' || path.length > 32767 || /[\0\r\n]/.test(path) || !isAbsolute(path) || !basename(path)) throw new Error('Drop files from disk.');
    return { path, name: basename(path) };
  });
  return { text, files, sessionId };
}
