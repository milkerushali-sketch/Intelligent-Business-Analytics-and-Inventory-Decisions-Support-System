import { loadBusinessContext } from '../services/assistant.service.js';

export async function getAutomationBusinessContext(req, res, next) {
  try {
    const context = await loadBusinessContext(req.businessId);
    if (!context) return res.status(404).json({ message: 'Business not found.' });
    return res.status(200).json({
      data: {
        business_id: req.businessId,
        ...context,
      },
    });
  } catch (error) {
    return next(error);
  }
}
