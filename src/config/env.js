import 'dotenv/config';
import { dirname, join } from 'node:path';

function toBool(value, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  return value === 'true' || value === '1';
}

function toInt(value, fallback) {
  const parsed = parseInt(value, 10);
  return Number.isNaN(parsed) ? fallback : parsed;
}

function positiveInt(value, fallback) {
  const parsed = toInt(value, fallback);
  return parsed > 0 ? parsed : fallback;
}

function safePositiveInt(value, fallback) {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}

export const env = {
  ownerName: process.env.OWNER_NAME || 'el propietario',

  cvUrl: process.env.CV_URL || '',
  githubUrl: process.env.GITHUB_URL || '',
  linkedinUrl: process.env.LINKEDIN_URL || '',

  authFolder: process.env.AUTH_FOLDER || 'auth',

  logLevel: process.env.LOG_LEVEL || 'info',

  humanModeMinutes: toInt(process.env.HUMAN_MODE_MINUTES, 30),

  messageGroupSeconds: Math.max(0, toInt(process.env.MESSAGE_GROUP_SECONDS, 4)),

  ownerPhone: process.env.OWNER_PHONE || '',
  ignoredContacts: process.env.IGNORED_CONTACTS || '',
  businessHours: process.env.BUSINESS_HOURS || '',
  businessDays: process.env.BUSINESS_DAYS || '',
  dailySummaryHour: toInt(process.env.DAILY_SUMMARY_HOUR, 21),

  contactsFile: process.env.CONTACTS_FILE || 'data/contacts.json',
  unknownContactsFile: process.env.UNKNOWN_CONTACTS_FILE || 'data/unknownContacts.json',
  conversationsFile: process.env.CONVERSATIONS_FILE || 'data/conversations.json',
  conversationsWarningBytes: safePositiveInt(process.env.CONVERSATIONS_WARNING_BYTES, 64 * 1024 * 1024),
  botSentFile: process.env.BOT_SENT_FILE || join(dirname(process.env.CONVERSATIONS_FILE || 'data/conversations.json'), 'botSentMessages.json'),
  botSentWarningCount: positiveInt(process.env.BOT_SENT_WARNING_COUNT, 100000),
  botSentShardCacheBytes: positiveInt(process.env.BOT_SENT_SHARD_CACHE_BYTES, 4 * 1024 * 1024),
  botControlFile: process.env.BOT_CONTROL_FILE || join(dirname(process.env.CONVERSATIONS_FILE || 'data/conversations.json'), 'botControl.json'),
  savedContactsFile: process.env.SAVED_CONTACTS_FILE || join(dirname(process.env.CONVERSATIONS_FILE || 'data/conversations.json'), 'contactos.vcf'),
  identitiesFile: process.env.IDENTITIES_FILE || join(dirname(process.env.CONVERSATIONS_FILE || 'data/conversations.json'), 'identities.json'),
  datasetPointerFile: process.env.DATASET_POINTER_FILE || join(dirname(process.env.CONVERSATIONS_FILE || 'data/conversations.json'), 'activeDataset.json'),
  initMarkerFile: process.env.INIT_MARKER_FILE || join(dirname(process.env.DATASET_POINTER_FILE || join(dirname(process.env.CONVERSATIONS_FILE || 'data/conversations.json'), 'activeDataset.json')), '.wp-bot-initialized.json'),
  instanceLockFile: process.env.INSTANCE_LOCK_FILE || join(dirname(process.env.CONVERSATIONS_FILE || 'data/conversations.json'), 'wp-bot.lock'),

  enableInteractiveMenu: toBool(process.env.ENABLE_INTERACTIVE_MENU, false),

  aiProvider: process.env.AI_PROVIDER || 'none',
  openaiApiKey: process.env.OPENAI_API_KEY || '',
  azureOpenaiKey: process.env.AZURE_OPENAI_KEY || '',
  azureOpenaiEndpoint: process.env.AZURE_OPENAI_ENDPOINT || '',
  geminiApiKey: process.env.GEMINI_API_KEY || '',
  ollamaBaseUrl: process.env.OLLAMA_BASE_URL || 'http://localhost:11434'
};
