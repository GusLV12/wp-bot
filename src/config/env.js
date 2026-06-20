import 'dotenv/config';

function toBool(value, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  return value === 'true' || value === '1';
}

function toInt(value, fallback) {
  const parsed = parseInt(value, 10);
  return Number.isNaN(parsed) ? fallback : parsed;
}

export const env = {
  ownerName: process.env.OWNER_NAME || 'el propietario',

  cvUrl: process.env.CV_URL || '',
  githubUrl: process.env.GITHUB_URL || '',
  linkedinUrl: process.env.LINKEDIN_URL || '',

  authFolder: process.env.AUTH_FOLDER || 'auth',

  logLevel: process.env.LOG_LEVEL || 'info',

  humanModeMinutes: toInt(process.env.HUMAN_MODE_MINUTES, 30),

  ownerPhone: process.env.OWNER_PHONE || '',
  dailySummaryHour: toInt(process.env.DAILY_SUMMARY_HOUR, 21),

  contactsFile: process.env.CONTACTS_FILE || 'data/contacts.json',
  unknownContactsFile: process.env.UNKNOWN_CONTACTS_FILE || 'data/unknownContacts.json',
  conversationsFile: process.env.CONVERSATIONS_FILE || 'data/conversations.json',

  enableInteractiveMenu: toBool(process.env.ENABLE_INTERACTIVE_MENU, true),

  aiProvider: process.env.AI_PROVIDER || 'none',
  openaiApiKey: process.env.OPENAI_API_KEY || '',
  azureOpenaiKey: process.env.AZURE_OPENAI_KEY || '',
  azureOpenaiEndpoint: process.env.AZURE_OPENAI_ENDPOINT || '',
  geminiApiKey: process.env.GEMINI_API_KEY || '',
  ollamaBaseUrl: process.env.OLLAMA_BASE_URL || 'http://localhost:11434'
};
