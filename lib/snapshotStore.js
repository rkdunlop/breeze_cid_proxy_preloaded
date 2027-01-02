'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { decodeSnapshot } = require('./cache');

function createStore(file, { io = fs, now = Date.now } = {}) {
  const backup = file + '.bak';
  async function load() {
    let primaryInvalid = false;
    for (const [name, source] of [[file, 'disk'], [backup, 'backup']]) {
      try {
        const snapshot = decodeSnapshot(await io.readFile(name, 'utf8'), now());
        return { snapshot, source: snapshot.legacy ? 'legacy-' + source : source, primaryInvalid };
      } catch (err) {
        if (source === 'disk' && err.code !== 'ENOENT') primaryInvalid = true;
      }
    }
    return { snapshot: null, source: null, primaryInvalid };
  }
  async function replace(target, content) {
    const temp = path.join(path.dirname(target), path.basename(target) + '.tmp-' + randomUUID());
    let handle;
    try {
      handle = await io.open(temp, 'wx', 0o600);
      await handle.writeFile(content, 'utf8');
      await handle.sync();
      await handle.close();
      handle = null;
      // Same-directory rename: never unlink the destination to make a failed rename work.
      await io.rename(temp, target);
    } finally {
      if (handle) await handle.close().catch(() => {});
      await io.unlink(temp).catch(() => {});
    }
  }
  async function save(snapshot) {
    // Only copy a validated primary to the backup. Never overwrite backup with corrupt data.
    let old;
    try {
      old = await io.readFile(file, 'utf8');
      decodeSnapshot(old, now());
    } catch (err) {
      if (err.code && !['ENOENT', 'INVALID_DISK'].includes(err.code)) throw err;
      old = undefined;
    }
    if (old !== undefined) await replace(backup, old);
    await replace(file, JSON.stringify({ version: 1, sourceFetchedAt: snapshot.sourceFetchedAt, persistedAt: now(), entries: snapshot.entries }));
  }
  return { load, save };
}
module.exports = { createStore };
