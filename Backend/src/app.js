import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { sessionMiddleware } from './config/session.js';
import { env } from './config/env.js';
import { requireAuthenticatedUser, requireBusinessMembership, verifyCsrfToken } from './middleware/auth.js';
import { denyBusinessApiUntilAuthConfigured } from './middleware/deny-business-api-until-auth.js';
import { errorHandler } from './middleware/error-handler.js';
import { notFoundHandler } from './middleware/not-found.js';
import { apiRateLimiter } from './middleware/rate-limit.js';
import automationRouter from './routes/automation.routes.js';
import authRouter from './routes/auth.routes.js';
import alertRouter from './routes/alert.routes.js';
import assistantRouter from './routes/assistant.routes.js';
import analyticsRouter from './routes/analytics.routes.js';
import catalogRouter from './routes/catalog.routes.js';
import healthRouter from './routes/health.routes.js';
import productRouter from './routes/product.routes.js';
import forecastRouter from './routes/forecast.routes.js';
import salesRouter from './routes/sales.routes.js';
import stockMovementRouter from './routes/stock-movement.routes.js';

const app = express();

app.set('trust proxy', 1);
app.use(helmet());
app.use(cors({ origin: env.frontendUrl, credentials: true }));
app.use(express.json({ limit: '10kb' }));
app.use('/api', apiRateLimiter);
app.use('/api', healthRouter);
app.use('/api/automation', automationRouter);
if (sessionMiddleware) {
  app.use('/api', sessionMiddleware);
  app.use('/api/auth', authRouter);
  app.use(
    '/api',
    requireAuthenticatedUser,
    requireBusinessMembership,
    verifyCsrfToken,
  );
  app.use('/api', catalogRouter);
  app.use('/api/analytics', analyticsRouter);
  app.use('/api/forecast', forecastRouter);
  app.use('/api/assistant', assistantRouter);
  app.use('/api/alerts', alertRouter);
  app.use('/api/products', productRouter);
  app.use('/api/sales', salesRouter);
  app.use('/api/stock-movements', stockMovementRouter);
} else {
  app.use('/api/auth', denyBusinessApiUntilAuthConfigured);
  app.use('/api', denyBusinessApiUntilAuthConfigured);
}
app.use(notFoundHandler);
app.use(errorHandler);

export default app;
