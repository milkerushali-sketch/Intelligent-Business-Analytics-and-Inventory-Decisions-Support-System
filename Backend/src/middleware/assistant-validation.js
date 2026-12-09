const MAX_QUESTION_LENGTH = 1000;
const MAX_HISTORY_MESSAGES = 3;
const MAX_HISTORY_MESSAGE_LENGTH = 300;

function sendValidationError(res, errors) {
  return res.status(400).json({ message: 'Validation failed.', errors });
}

function requireAuthorizedBusiness(req, res) {
  if (req.authorizedBusinessId) return true;
  res.status(403).json({
    code: 'BUSINESS_ACCESS_DENIED',
    message: 'Business access is not authorized.',
  });
  return false;
}

export function validateAssistantStatus(req, res, next) {
  if (!requireAuthorizedBusiness(req, res)) return undefined;
  req.businessId = req.authorizedBusinessId;
  return next();
}

export function validateAssistantChat(req, res, next) {
  if (!requireAuthorizedBusiness(req, res)) return undefined;
  const errors = {};
  const body = req.body;

  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    return sendValidationError(res, { body: 'Must be a JSON object.' });
  }

  const allowedFields = new Set(['business_id', 'question', 'history']);
  for (const field of Object.keys(body)) {
    if (!allowedFields.has(field)) errors[field] = 'Field is not supported.';
  }

  if (
    body.business_id !== undefined
    && body.business_id !== req.authorizedBusinessId
  ) {
    return res.status(403).json({
      code: 'BUSINESS_ACCESS_DENIED',
      message: 'Business access is not authorized.',
    });
  }

  const question = typeof body.question === 'string'
    ? body.question.trim()
    : '';
  if (question.length === 0 || question.length > MAX_QUESTION_LENGTH) {
    errors.question = `Must contain 1 to ${MAX_QUESTION_LENGTH} characters.`;
  }

  const history = body.history ?? [];
  if (!Array.isArray(history) || history.length > MAX_HISTORY_MESSAGES) {
    errors.history = `Must contain no more than ${MAX_HISTORY_MESSAGES} messages.`;
  } else {
    history.forEach((message, index) => {
      if (
        message === null
        || typeof message !== 'object'
        || Array.isArray(message)
        || !['user', 'assistant'].includes(message.role)
        || typeof message.content !== 'string'
        || message.content.trim().length === 0
        || message.content.length > MAX_HISTORY_MESSAGE_LENGTH
      ) {
        errors[`history[${index}]`] =
          `Must contain a user or assistant message up to ${MAX_HISTORY_MESSAGE_LENGTH} characters.`;
      }
    });
  }

  if (Object.keys(errors).length > 0) return sendValidationError(res, errors);

  req.businessId = req.authorizedBusinessId;
  req.assistantInput = {
    question,
    history: history.map(({ role, content }) => ({
      role,
      content: content.trim(),
    })),
  };
  return next();
}
