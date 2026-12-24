const logger = require('./logger');

const ENC_PREFIX = 'enc:v1:';
let warnedUnavailable = false;

function getSafeStorage() {
  try {
    const electron = require('electron');
    if (electron && electron.safeStorage && typeof electron.safeStorage.isEncryptionAvailable === 'function') {
      return electron.safeStorage;
    }
  } catch {}
  return null;
}

function isEncrypted(value) {
  return typeof value === 'string' && value.startsWith(ENC_PREFIX);
}

function isAvailable() {
  const ss = getSafeStorage();
  try {
    const ok = Boolean(ss && ss.isEncryptionAvailable());
    if (!ok && !warnedUnavailable) {
      warnedUnavailable = true;
      logger.warn('secrets', 'Electron safeStorage non disponibile: i segreti resteranno leggibili finche non disponibile.');
    }
    return ok;
  } catch (err) {
    if (!warnedUnavailable) {
      warnedUnavailable = true;
      logger.warn('secrets', 'Errore verifica safeStorage', err);
    }
    return false;
  }
}

function encryptSecret(plain) {
  if (typeof plain !== 'string' || !plain) return '';
  if (isEncrypted(plain)) return plain;
  if (!isAvailable()) return plain;
  try {
    const ss = getSafeStorage();
    const buf = ss.encryptString(plain);
    return ENC_PREFIX + buf.toString('base64');
  } catch (err) {
    logger.warn('secrets', 'Cifratura safeStorage fallita, salvo in chiaro come fallback', err);
    return plain;
  }
}

function decryptSecret(stored) {
  if (typeof stored !== 'string' || !stored) return '';
  if (!isEncrypted(stored)) return stored;
  if (!isAvailable()) {
    logger.warn('secrets', 'Impossibile decifrare un segreto: safeStorage non disponibile.');
    return '';
  }
  try {
    const ss = getSafeStorage();
    const b64 = stored.slice(ENC_PREFIX.length);
    return ss.decryptString(Buffer.from(b64, 'base64'));
  } catch (err) {
    logger.warn('secrets', 'Decifratura safeStorage fallita', err);
    return '';
  }
}

function needsMigration(stored) {
  return typeof stored === 'string' && stored.length > 0 && !isEncrypted(stored) && isAvailable();
}

module.exports = {
  ENC_PREFIX,
  isEncrypted,
  isAvailable,
  encryptSecret,
  decryptSecret,
  needsMigration
};
