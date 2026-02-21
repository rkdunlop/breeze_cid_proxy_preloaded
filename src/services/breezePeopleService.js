const breezeClient = require('../../lib/breezeClient');

async function listPeople({ details = 1, filterJson = null, limit = 0, offset = 0 } = {}) {
  const params = new URLSearchParams();
  params.set('details', String(details));
  params.set('limit', String(limit));
  params.set('offset', String(offset));

  if (filterJson) {
    params.set('filter_json', JSON.stringify(filterJson));
  }

  const { data } = await breezeClient.get(`/people?${params.toString()}`);
  return Array.isArray(data) ? data : [];
}

async function getDirectoryPeople() {
  const directoryFilter = { 883493060: '*' };
  return listPeople({ details: 1, filterJson: directoryFilter, limit: 0, offset: 0 });
}

function getPersonDetailsObject(person = {}) {
  return person?.details?.details || person?.details || {};
}

async function getPersonDetails(personId) {
  const { data } = await breezeClient.get(`/people/${encodeURIComponent(personId)}?details=1`);
  return getPersonDetailsObject(data);
}

async function updatePersonFields(personId, fields) {
  const payload = new URLSearchParams({
    person_id: String(personId),
    fields_json: JSON.stringify(fields),
  });

  await breezeClient.post('/people/update', payload.toString(), {
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  });
}

module.exports = {
  listPeople,
  getDirectoryPeople,
  getPersonDetailsObject,
  getPersonDetails,
  updatePersonFields,
};
