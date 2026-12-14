import { Router } from 'express';
import { getAutomationBusinessContext } from '../controllers/automation.controller.js';
import { postChat } from '../controllers/assistant.controller.js';
import { requireAutomationAuth } from '../middleware/automation-auth.js';
import { validateAssistantChat } from '../middleware/assistant-validation.js';
import { assistantRateLimiter } from '../middleware/rate-limit.js';

const automationRouter = Router();

automationRouter.use(requireAutomationAuth);
automationRouter.get('/context', getAutomationBusinessContext);
automationRouter.post(
  '/assistant',
  assistantRateLimiter,
  validateAssistantChat,
  postChat,
);

export default automationRouter;
