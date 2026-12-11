const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const YAML = require('yaml');
const contract = YAML.parse(readFileSync(resolve(__dirname, '../../contracts/openapi/tenant-course.v1.yaml'), 'utf8'));

// Only the schema vocabulary used by this contract. This is not a general OpenAPI validator.
function reference(ref) {
  assert.ok(ref.startsWith('#/'), `Unsupported contract ref ${ref}`);
  return ref.slice(2).split('/').reduce((value, key) => {
    assert.ok(Object.hasOwn(value, key), `Unresolved ref ${ref}`);
    return value[key];
  }, contract);
}
function assertSchema(value, schema, location = 'body') {
  if (schema.$ref) return assertSchema(value, reference(schema.$ref), location);
  if (schema.enum) assert.ok(schema.enum.includes(value), `${location}: enum`);
  if (value === null && schema.nullable) return;
  if (schema.type === 'object') {
    assert.ok(value && typeof value === 'object' && !Array.isArray(value), location);
    for (const field of schema.required || []) assert.ok(Object.hasOwn(value, field), `${location}.${field}: required`);
    for (const [key, item] of Object.entries(value)) {
      if (schema.properties?.[key]) assertSchema(item, schema.properties[key], `${location}.${key}`);
      else if (schema.additionalProperties === false) assert.fail(`${location}.${key}: unexpected`);
      else if (typeof schema.additionalProperties === 'object') assertSchema(item, schema.additionalProperties, `${location}.${key}`);
    }
  } else if (schema.type === 'array') {
    assert.ok(Array.isArray(value), location);
    assert.ok(value.length <= (schema.maxItems ?? Infinity), location);
    value.forEach((item, index) => assertSchema(item, schema.items, `${location}[${index}]`));
  } else if (schema.type === 'string') {
    assert.equal(typeof value, 'string', location);
    assert.ok(value.length >= (schema.minLength || 0) && value.length <= (schema.maxLength ?? Infinity), location);
    if (schema.pattern) assert.match(value, new RegExp(schema.pattern), location);
    if (schema.format === 'date-time') assert.ok(Number.isFinite(Date.parse(value)), location);
  } else if (schema.type === 'integer') {
    assert.ok(Number.isSafeInteger(value), location);
    assert.ok(value >= (schema.minimum ?? -Infinity) && value <= (schema.maximum ?? Infinity), location);
  } else if (schema.type === 'boolean') assert.equal(typeof value, 'boolean', location);
}
function assertResponse(value, schemaName) {
  assertSchema(value, contract.components.schemas[schemaName]);
  if (value.successful && value.data.pagination) {
    const page = value.data.pagination;
    assert.equal(page.totalPages, Math.ceil(page.total / page.limit));
    const rows = value.data.tenants || value.data.courses;
    assert.ok(rows.length <= page.limit);
  }
}
module.exports = { contract, reference, assertSchema, assertResponse };
