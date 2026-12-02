// Firmware manifest resolver and stage validation (E7).
// This module is loaded before the PS4/PS5 implementation manifest.

function resolve_firmware_manifest(manifest, version, options = {}) {
  if (!manifest || typeof manifest !== 'object') {
    throw new Error('Firmware manifest is missing');
  }

  const major = Number(version && version.major);
  const minor = Number(version && version.minor);
  if (!Number.isInteger(major) || !Number.isInteger(minor)) {
    throw new Error('Firmware version is not initialized');
  }

  const majorManifest = manifest[major];
  if (!majorManifest) {
    throw new Error(`Unsupported firmware ${major}.${minor.toString(16)}`);
  }

  const exact = majorManifest[minor];
  if (exact && exact.inherit === true) {
    throw new Error(`Invalid self-inheriting manifest ${major}.${minor.toString(16)}`);
  }
  if (exact) return exact;

  // Inheritance must be declared by the manifest, never inferred from the
  // nearest lower firmware entry.
  const inherit = majorManifest.inherit;
  let sourceMinor = inherit && inherit[minor];
  if (sourceMinor === undefined && inherit && inherit['*'] === 'nearest') {
    const candidates = Object.keys(majorManifest)
      .filter((key) => /^\d+$/.test(key) && Number(key) < minor)
      .map(Number);
    sourceMinor = candidates.length > 0 ? Math.max(...candidates) : undefined;
  }
  if (sourceMinor === undefined) sourceMinor = inherit && inherit['*'];
  if (sourceMinor === undefined) {
    throw new Error(`Firmware ${major}.${minor.toString(16)} has no manifest`);
  }

  const source = majorManifest[sourceMinor];
  if (!source || source.inherit === true) {
    throw new Error(`Firmware ${major}.${minor.toString(16)} has invalid inherit source`);
  }

  if (options.logger) {
    options.logger.debug(
      `[manifest] ${major}.${minor.toString(16)} explicitly inherits ${major}.${Number(sourceMinor).toString(16)}`,
    );
  }
  return source;
}

function validate_manifest_offsets(stage, manifest, required) {
  if (!Array.isArray(required) || required.length === 0) return manifest;

  const missing = required.filter((key) => manifest[key] === undefined || manifest[key] === null);
  if (missing.length > 0) {
    throw new Error(`${stage}: offset belum tersedia: ${missing.join(', ')}`);
  }
  return manifest;
}

function probe_manifest_offsets(stage, manifest, probes = {}, context = {}) {
  const results = {};
  for (const [name, probe] of Object.entries(probes)) {
    const value = manifest[probe.offset];
    if (value === undefined || value === null) {
      throw new Error(`${stage}: probe ${name} membutuhkan offset ${probe.offset}`);
    }

    if (probe.kind === 'alignment') {
      const base = context[probe.base];
      if (!base || typeof base.add !== 'function') {
        throw new Error(`${stage}: base ${probe.base} belum tersedia untuk probe ${name}`);
      }
      results[name] = base.add(value);
    } else {
      results[name] = value;
    }
  }
  return results;
}
