function createAddressService({
  cache,
  getDirectoryPeople,
  getPersonDetailsObject,
  getPersonDetails,
  updatePersonFields,
}) {
  const PHONE_KEYS = ['home', 'mobile', 'work'];
  const MAX_BULK_ITEMS = 100;
  const ADDRESS_FIELD_KEYS = {
    address1: ['address', 'street_address', 'address1', 'mailing_address'],
    address2: ['address2', 'street_address_2', 'apt_suite', 'suite'],
    city: ['city', 'mailing_city'],
    state: ['state', 'region', 'mailing_state'],
    postalCode: ['zip', 'postal_code', 'zipcode', 'mailing_zip'],
    country: ['country', 'mailing_country'],
  };

  const normalizePhone = (num) => {
    if (!num) return null;

    return String(num)
      .replace(/[^\d]/g, '')
      .replace(/^1?(\d{10})$/, '1$1');
  };

  function firstNonEmpty(details, keys) {
    for (const key of keys) {
      const value = details[key];
      if (typeof value === 'string' && value.trim()) return value.trim();
    }

    return null;
  }

  function extractAddress(details = {}) {
    const direct = {
      address1: firstNonEmpty(details, ADDRESS_FIELD_KEYS.address1),
      address2: firstNonEmpty(details, ADDRESS_FIELD_KEYS.address2),
      city: firstNonEmpty(details, ADDRESS_FIELD_KEYS.city),
      state: firstNonEmpty(details, ADDRESS_FIELD_KEYS.state),
      postalCode: firstNonEmpty(details, ADDRESS_FIELD_KEYS.postalCode),
      country: firstNonEmpty(details, ADDRESS_FIELD_KEYS.country),
    };

    if (Object.values(direct).some((v) => v)) {
      return direct;
    }

    let groupedAddress = null;

    for (const value of Object.values(details || {})) {
      if (!Array.isArray(value)) continue;

      const candidate = value.find(
        (row) =>
          row &&
          typeof row === 'object' &&
          (row.field_type === 'address_primary' ||
            row.street_address ||
            row.city ||
            row.state ||
            row.zip),
      );

      if (candidate) {
        groupedAddress = candidate;
        break;
      }
    }

    if (!groupedAddress) {
      return direct;
    }

    return {
      address1: (groupedAddress.street_address || '').trim() || null,
      address2: (groupedAddress.street_address_2 || '').trim() || null,
      city: (groupedAddress.city || '').trim() || null,
      state: (groupedAddress.state || '').trim() || null,
      postalCode: (groupedAddress.zip || '').trim() || null,
      country: (groupedAddress.country || '').trim() || null,
    };
  }

  function buildAddressFieldsPatch(existingDetails = {}, patch = {}) {
    const next = {};

    const map = {
      address1: ADDRESS_FIELD_KEYS.address1,
      address2: ADDRESS_FIELD_KEYS.address2,
      city: ADDRESS_FIELD_KEYS.city,
      state: ADDRESS_FIELD_KEYS.state,
      postalCode: ADDRESS_FIELD_KEYS.postalCode,
      country: ADDRESS_FIELD_KEYS.country,
    };

    for (const [sourceKey, candidateKeys] of Object.entries(map)) {
      if (!Object.prototype.hasOwnProperty.call(patch, sourceKey)) continue;

      const value = patch[sourceKey];
      if (value !== null && typeof value !== 'string') {
        throw new Error(`Invalid value for ${sourceKey}: expected string or null`);
      }

      const targetKey =
        candidateKeys.find((key) => Object.prototype.hasOwnProperty.call(existingDetails, key)) ||
        candidateKeys[0];
      next[targetKey] = value === null ? '' : value;
    }

    return next;
  }

  function validateBulkArray(items, keyName) {
    if (!Array.isArray(items) || items.length === 0) {
      throw new Error(`\`${keyName}\` must be a non-empty array`);
    }

    if (items.length > MAX_BULK_ITEMS) {
      throw new Error(`\`${keyName}\` cannot exceed ${MAX_BULK_ITEMS} items`);
    }
  }

  function normalizePageValue(value, fallback) {
    if (value === undefined || value === null || value === '') return fallback;
    const num = Number(value);

    if (!Number.isInteger(num) || num < 0) {
      throw new Error('limit/offset must be non-negative integers');
    }

    return num;
  }

  function validateFilterJson(filterJson) {
    if (!filterJson || typeof filterJson !== 'object' || Array.isArray(filterJson)) {
      throw new Error('`filterJson` must be an object');
    }
  }

  function findPersonByPhoneInDirectory(people, phone) {
    for (const person of people) {
      const details = getPersonDetailsObject(person);
      for (const key of PHONE_KEYS) {
        if (normalizePhone(details[key]) === phone) {
          return person;
        }
      }
    }

    return null;
  }

  async function resolvePersonIdByPhone(phone) {
    const existing = cache.get(phone);
    if (existing?.personId) return existing.personId;

    const people = await getDirectoryPeople();
    const person = findPersonByPhoneInDirectory(people, phone);
    if (!person) return null;

    const name = `${person.first_name || ''} ${person.last_name || ''}`.trim();
    cache.set(phone, { name, personId: person.id });

    return person.id;
  }

  async function resolvePersonIdByInput(input = {}) {
    if (input.personId) return String(input.personId);

    if (input.phone) {
      const phone = normalizePhone(input.phone);
      if (!phone) throw new Error('Invalid phone number');

      const personId = await resolvePersonIdByPhone(phone);
      if (!personId) throw new Error('No matching person found for phone number');

      return String(personId);
    }

    throw new Error('Provide either personId or phone');
  }

  async function fetchAddressByInput(input = {}) {
    const personId = await resolvePersonIdByInput(input);
    const details = await getPersonDetails(personId);

    return {
      personId,
      phone: input.phone ? normalizePhone(input.phone) : null,
      address: extractAddress(details),
      details,
    };
  }

  async function processAddressUpdate(personId, body) {
    const { fields, address } = body || {};

    if (!fields && !address) {
      throw new Error(
        'Provide either `fields` (exact Breeze fields_json) or `address` (canonical fields).',
      );
    }

    let fieldsToUpdate = fields;

    if (!fieldsToUpdate && address) {
      const details = await getPersonDetails(personId);
      fieldsToUpdate = buildAddressFieldsPatch(details, address);
    }

    if (
      !fieldsToUpdate ||
      typeof fieldsToUpdate !== 'object' ||
      Object.keys(fieldsToUpdate).length === 0
    ) {
      throw new Error('No address fields to update');
    }

    await updatePersonFields(personId, fieldsToUpdate);

    const updatedDetails = await getPersonDetails(personId);
    return {
      personId,
      updatedFields: fieldsToUpdate,
      address: extractAddress(updatedDetails),
      details: updatedDetails,
    };
  }

  return {
    PHONE_KEYS,
    MAX_BULK_ITEMS,
    normalizePhone,
    extractAddress,
    validateBulkArray,
    normalizePageValue,
    validateFilterJson,
    fetchAddressByInput,
    resolvePersonIdByInput,
    processAddressUpdate,
  };
}

module.exports = createAddressService;
