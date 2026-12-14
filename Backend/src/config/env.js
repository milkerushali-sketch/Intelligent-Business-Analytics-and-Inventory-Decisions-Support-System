import 'dotenv/config';

const port = Number(process.env.PORT ?? 5000);

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('PORT must be an integer between 1 and 65535.');
}

export const env = {
  port,
  nodeEnv: process.env.NODE_ENV ?? 'development',
  databaseUrl: process.env.DATABASE_URL ?? '',
  frontendUrl: process.env.FRONTEND_URL ?? 'http://localhost:5173',
  sessionSecret: process.env.SESSION_SECRET ?? '',
  inventoryAlertWebhookUrl: process.env.INVENTORY_ALERT_WEBHOOK_URL ?? '',
  inventoryAlertWebhookToken: process.env.INVENTORY_ALERT_WEBHOOK_TOKEN ?? '',
  n8nAutomationToken: process.env.N8N_AUTOMATION_TOKEN ?? '',
  n8nAutomationBusinessId: process.env.N8N_AUTOMATION_BUSINESS_ID ?? '',
  forecastPythonExecutable:
    process.env.FORECAST_PYTHON_EXECUTABLE ?? 'python',
  forecastArtifactsDirectory: process.env.FORECAST_ARTIFACTS_DIR ?? '',
  forecastTrainingToken: process.env.FORECAST_TRAINING_TOKEN ?? '',
  watsonxApiUrl: process.env.WATSONX_API_URL ?? '',
  watsonxApiKey: process.env.WATSONX_API_KEY ?? '',
  watsonxProjectId: process.env.WATSONX_PROJECT_ID ?? '',
  watsonxModelId: process.env.WATSONX_MODEL_ID ?? '',
  watsonxApiVersion: process.env.WATSONX_API_VERSION ?? '2024-05-31',
  geminiApiKey: process.env.GEMINI_API_KEY ?? '',
  geminiModel: process.env.GEMINI_MODEL?.trim() || 'gemini-3.8-flash',
};
