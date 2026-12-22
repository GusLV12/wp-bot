const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

export function validateDatasetFile(field, data) {
  if (field === 'contactsFile' || field === 'unknownContactsFile') {
    return Array.isArray(data) && data.every((item) => object(item) && typeof item.phone === 'string' && item.phone.length > 0);
  }
  if (field === 'conversationsFile') {
    return object(data) && Object.values(data).every((item) => object(item) && typeof item.state === 'string' && Array.isArray(item.history) &&
      (item.messageReceipts === undefined || (object(item.messageReceipts) && Object.entries(item.messageReceipts).every(([key, receipt]) =>
        /^[a-f0-9]{64}$/.test(key) && object(receipt) && ['incoming', 'manual'].includes(receipt.kind) &&
        /^[a-f0-9]{64}$/.test(receipt.fingerprint || '') && ['pending', 'completed', 'conflict', 'missing-id', 'possible-duplicate', 'reviewed'].includes(receipt.status) &&
        typeof receipt.text === 'string' && (receipt.selection === null || typeof receipt.selection === 'string') && typeof receipt.createdAt === 'string' &&
        (receipt.relatedConversation === undefined || /^[a-f0-9]{64}$/.test(receipt.relatedConversation)) &&
        (receipt.status !== 'reviewed' || (['pending', 'conflict', 'missing-id', 'possible-duplicate'].includes(receipt.reviewedFrom) &&
          ['delivered', 'not-delivered', 'uncertain', 'not-applicable'].includes(receipt.reviewDecision) && typeof receipt.reviewedAt === 'string'))))));
  }
  if (field === 'identitiesFile') {
    return Array.isArray(data) && data.every((item) => object(item) && typeof item.lid === 'string' && typeof item.phone === 'string' && /^\d+@lid$/.test(item.lid) && /^\d+$/.test(item.phone) && [null, item.lid, item.phone].includes(item.canonical));
  }
  if (field === 'botSentFile') return isEchoDescriptor(data) || (Array.isArray(data) && data.every((id) => typeof id === 'string' && id.length > 0));
  return false;
}
import { isEchoDescriptor } from '../services/echoFileStore.js';
