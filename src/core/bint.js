// Small BInt contract helpers. The concrete BInt implementation remains in
// misc.js for compatibility with the exploit bootstrap.
function isBIntValue(value) {
  return typeof BInt !== 'undefined' && value instanceof BInt;
}

function assertBIntValue(value, name = 'value') {
  if (!isBIntValue(value)) {
    throw new TypeError(`${name} must be a BInt`);
  }
  return value;
}
