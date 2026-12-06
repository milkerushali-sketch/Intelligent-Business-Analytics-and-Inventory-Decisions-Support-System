import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { env } from './config/env.js';
import { errorHandler } from './middleware/error-handler.js';
import { notFoundHandler } from './middleware/not-found.js';
import { apiRateLimiter } from './middleware/rate-limit.js';
import alertRouter from './routes/alert.routes.js';
import analyticsRouter from './routes/analytics.routes.js';
import catalogRouter from './routes/catalog.routes.js';
import healthRouter from './routes/health.routes.js';
import productRouter from './routes/product.routes.js';
import forecastRouter from './routes/forecast.routes.js';
import salesRouter from './routes/sales.routes.js';
import stockMovementRouter from './routes/stock-movement.routes.js';

const app = express();

app.use(helmet());
app.use(cors({ origin: env.frontendUrl }));
app.use(express.json({ limit: '10kb' }));
app.use('/api', apiRateLimiter);
app.use('/api', healthRouter);
app.use('/api', catalogRouter);
app.use('/api/analytics', analyticsRouter);
app.use('/api/forecast', forecastRouter);
app.use('/api/alerts', alertRouter);
app.use('/api/products', productRouter);
app.use('/api/sales', salesRouter);
app.use('/api/stock-movements', stockMovementRouter);
app.use(notFoundHandler);
app.use(errorHandler);

export default app;
