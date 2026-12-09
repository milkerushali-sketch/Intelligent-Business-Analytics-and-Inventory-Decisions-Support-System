import { Router } from 'express';
import {
  getStatus,
  postChat,
} from '../controllers/assistant.controller.js';
import {
  validateAssistantChat,
  validateAssistantStatus,
} from '../middleware/assistant-validation.js';
import { assistantRateLimiter } from '../middleware/rate-limit.js';

const assistantRouter = Router();

assistantRouter.get('/status', validateAssistantStatus, getStatus);
assistantRouter.post(
  '/chat',
  assistantRateLimiter,
  validateAssistantChat,
  postChat,
);

export default assistantRouter;
