import { Router } from 'express';
import {
  getModelPerformance,
  getOverview,
  getProduct,
  getRecommendations,
  trainModels,
} from '../controllers/forecast.controller.js';
import {
  requireForecastTrainingToken,
  validateForecastProduct,
  validateForecastQuery,
  validateForecastTraining,
} from '../middleware/forecast-validation.js';

const forecastRouter = Router();

forecastRouter.get('/overview', validateForecastQuery, getOverview);
forecastRouter.get(
  '/products/:id',
  validateForecastProduct,
  getProduct,
);
forecastRouter.get(
  '/model-performance',
  validateForecastQuery,
  getModelPerformance,
);
forecastRouter.get(
  '/recommendations',
  validateForecastQuery,
  getRecommendations,
);
forecastRouter.post(
  '/train',
  requireForecastTrainingToken,
  validateForecastTraining,
  trainModels,
);

export default forecastRouter;
