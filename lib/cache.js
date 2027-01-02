'use strict';

const HOUR = 3600000;
const validName = (value) =>
  typeof value === 'string' && value.trim() !== '' && Buffer.byteLength(value.trim()) <= 256 &&
  !/^[{[<]/.test(value.trim()) && !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value.trim()) &&
  !/[\x00-\x1f\x7f\uFFFD]/.test(value) && Buffer.from(value, 'utf8').toString('utf8') === value;

function normalizePhone(value) {
  if (typeof value !== 'string' || !/^\+?[0-9(). -]+$/.test(value.trim())) return null;
  const digits = value.replace(/\D/g, '');
  if (digits.length === 10) return '1' + digits;
  return /^\d{7,15}$/.test(digits) ? digits : null;
}

function fault(code) {
  return Object.assign(new Error(code), { code });
}

function candidate(data, fetchedAt, previousSize = 0, shrinkFraction = 0.25) {
  if (!Array.isArray(data)) throw fault('INVALID_PAYLOAD');
  const entries = Object.create(null);
  const counts = { people: data.length, assignments: 0, collisions: 0, unique: 0, skippedInvalidPhoneFields: 0 };
  for (const person of data) {
    const details = person?.details?.details;
    if (!details || typeof details !== 'object' || Array.isArray(details)) throw fault('INVALID_PAYLOAD');
    const phones = new Set();
    for (const key of ['home', 'mobile', 'work']) {
      const raw = details[key];
      if (raw == null || (typeof raw === 'string' && !raw.trim())) continue;
      // A malformed scalar phone field is not a malformed directory. Never
      // extract digits from extension text or placeholders; skip only this field.
      // Unexpected structured/boolean values still signal a schema change.
      if (typeof raw !== 'string' && !(typeof raw === 'number' && Number.isSafeInteger(raw) && raw >= 0)) {
        throw fault('INVALID_PAYLOAD');
      }
      const phone = normalizePhone(String(raw));
      if (!phone) {
        counts.skippedInvalidPhoneFields++;
        continue;
      }
      phones.add(phone);
    }
    if (!phones.size) continue;
    if (typeof person.first_name !== 'string' || typeof person.last_name !== 'string') throw fault('INVALID_PAYLOAD');
    const name = (person.first_name + ' ' + person.last_name).trim();
    if (!validName(name)) throw fault('INVALID_PAYLOAD');
    for (const phone of phones) {
      if (Object.hasOwn(entries, phone)) counts.collisions++;
      entries[phone] = Object.freeze({ name });
      counts.assignments++;
    }
  }
  counts.unique = Object.keys(entries).length;
  if (!counts.unique) throw fault('EMPTY');
  if (previousSize && counts.unique < previousSize * (1 - shrinkFraction)) throw fault('SHRINK_GUARD');
  return Object.freeze({ version: 1, sourceFetchedAt: fetchedAt, entries: Object.freeze(entries), counts: Object.freeze(counts) });
}

function decodeSnapshot(raw, now) {
  const data = JSON.parse(raw);
  if (!data || !data.entries || typeof data.entries !== 'object' || Array.isArray(data.entries)) throw fault('INVALID_DISK');
  const legacy = data.version === undefined;
  if (!legacy && data.version !== 1) throw fault('INVALID_DISK');
  const rawTime = legacy ? data.savedAt : data.sourceFetchedAt;
  const time = typeof rawTime === 'number' ? rawTime : typeof rawTime === 'string' ? Date.parse(rawTime) : NaN;
  if (!Number.isFinite(time) || time <= 0 || time > now) throw fault('INVALID_DISK');
  const entries = Object.create(null);
  for (const [phone, entry] of Object.entries(data.entries)) {
    if (!/^\d{7,15}$/.test(phone) || normalizePhone(phone) !== phone || !validName(entry?.name)) throw fault('INVALID_DISK');
    entries[phone] = Object.freeze({ name: entry.name.trim() });
  }
  if (!Object.keys(entries).length) throw fault('INVALID_DISK');
  const persistedAt = typeof data.persistedAt === 'number' && data.persistedAt >= time && data.persistedAt <= now ? data.persistedAt : time;
  return Object.freeze({ version: 1, sourceFetchedAt: time, persistedAt, entries: Object.freeze(entries), legacy });
}
module.exports = { HOUR, normalizePhone, validName, candidate, decodeSnapshot, fault };
