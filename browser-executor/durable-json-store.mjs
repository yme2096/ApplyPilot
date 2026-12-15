import { open, readFile, rename, rm } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';

/** Atomic JSON persistence with serialized read-modify-write operations. */
export function createDurableJsonStore(path) {
  let writeQueue = Promise.resolve();

  async function read() {
    try {
      const value = JSON.parse(await readFile(path, 'utf8'));
      return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    } catch (error) {
      if (error.code === 'ENOENT') return {};
      throw error;
    }
  }

  async function persist(value) {
    const temporary = `${path}.${randomUUID()}.tmp`;
    try {
      const handle = await open(temporary, 'wx');
      try { await handle.writeFile(JSON.stringify(value)); await handle.sync(); }
      finally { await handle.close(); }
      await rename(temporary, path);
    } catch (error) {
      await rm(temporary, { force: true }).catch(() => {});
      throw error;
    }
  }

  function update(mutator) {
    const operation = writeQueue.catch(() => {}).then(async () => {
      const value = await read();
      const result = await mutator(value);
      await persist(value);
      return result;
    });
    writeQueue = operation.catch(() => {});
    return operation;
  }

  return { read, update };
}
