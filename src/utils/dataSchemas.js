const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

export function validateDatasetFile(field, data) {
  if (field === 'contactsFile' || field === 'unknownContactsFile') {
    return Array.isArray(data) && data.every((item) => object(item) && typeof item.phone === 'string' && item.phone.length > 0);
  }
  if (field === 'conversationsFile') {
    return object(data) && Object.values(data).every((item) => object(item) && typeof item.state === 'string' && Array.isArray(item.history));
  }
  if (field === 'identitiesFile') {
    return Array.isArray(data) && data.every((item) => object(item) && typeof item.lid === 'string' && typeof item.phone === 'string' && /^\d+@lid$/.test(item.lid) && /^\d+$/.test(item.phone) && [null, item.lid, item.phone].includes(item.canonical));
  }
  if (field === 'botSentFile') return isEchoDescriptor(data) || (Array.isArray(data) && data.every((id) => typeof id === 'string' && id.length > 0));
  return false;
}
import { isEchoDescriptor } from '../services/echoFileStore.js';
