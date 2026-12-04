import {
  ForecastingUnavailableError,
  ForecastTrainingInProgressError,
  getForecastModelPerformance,
  getForecastOverview,
  getForecastRecommendations,
  getProductForecast,
  trainForecastModels,
} from '../services/forecast.service.js';

function respondWithServiceError(error, res, next) {
  if (error instanceof ForecastTrainingInProgressError) {
    return res.status(409).json({ message: error.message });
  }
  if (error instanceof ForecastingUnavailableError) {
    return res.status(503).json({ message: error.message });
  }
  return next(error);
}

export async function getOverview(req, res, next) {
  try {
    const data = await getForecastOverview(req.businessId);
    if (!data) return res.status(404).json({ message: 'Business not found.' });
    return res.status(200).json({ data });
  } catch (error) {
    return respondWithServiceError(error, res, next);
  }
}

export async function getProduct(req, res, next) {
  try {
    const data = await getProductForecast(
      req.businessId,
      req.productId,
      req.forecastOptions,
    );
    if (!data) return res.status(404).json({ message: 'Product not found.' });
    return res.status(200).json({ data });
  } catch (error) {
    return respondWithServiceError(error, res, next);
  }
}

export async function getRecommendations(req, res, next) {
  try {
    const data = await getForecastRecommendations(
      req.businessId,
      req.forecastOptions,
    );
    if (!data) return res.status(404).json({ message: 'Business not found.' });
    return res.status(200).json({ data });
  } catch (error) {
    return respondWithServiceError(error, res, next);
  }
}

export async function getModelPerformance(req, res, next) {
  try {
    const data = await getForecastModelPerformance(req.businessId);
    if (!data) return res.status(404).json({ message: 'Business not found.' });
    return res.status(200).json({ data });
  } catch (error) {
    return respondWithServiceError(error, res, next);
  }
}

export async function trainModels(req, res, next) {
  try {
    const data = await trainForecastModels(req.businessId);
    if (!data) return res.status(404).json({ message: 'Business not found.' });
    const statusCode = data.status === 'insufficient_history' ? 409 : 200;
    return res.status(statusCode).json({ data });
  } catch (error) {
    return respondWithServiceError(error, res, next);
  }
}
