const { isValidIsoDate, isValidTime } = require('./safetyValidator');

const VALID_PRIORITIES = ['High', 'Medium', 'Low'];

const VALID_CATEGORIES = [
  'Personal',
  'Education',
  'Work',
  'Health',
  'Other'
];

// Check cancellation
function checkCancellation(signal) {
  if (signal?.aborted) {
    throw signal.reason || new Error('AI reasoning cancelled.');
  }
}

// Validate structured AI response
function validateAIResponse(response, localResult) {
  if (!response || typeof response !== 'object') {
    throw new Error('Invalid AI response.');
  }

  if (
    typeof response.title !== 'string' ||
    !response.title.trim() ||
    response.title.length > 120
  ) {
    throw new Error('Invalid task title.');
  }

  if (!isValidIsoDate(response.dueDate)) {
    throw new Error('Invalid deadline.');
  }

  if (response.dueDate !== localResult.dueDate) {
    throw new Error('AI deadline differs from document extraction.');
  }

  if (
    typeof response.dueTime !== 'string' ||
    !isValidTime(response.dueTime) ||
    response.dueTime !== localResult.dueTime
  ) {
    throw new Error('Invalid or inconsistent deadline time.');
  }

  if (!VALID_PRIORITIES.includes(response.priority)) {
    throw new Error('Invalid task priority.');
  }

  if (!VALID_CATEGORIES.includes(response.category)) {
    throw new Error('Invalid task category.');
  }

  if (
    typeof response.confidence !== 'number' ||
    !Number.isFinite(response.confidence) ||
    response.confidence < 0 ||
    response.confidence > 1
  ) {
    throw new Error('Invalid confidence score.');
  }

  // Preserve locally extracted facts and safety flags.
  return {
    ...localResult,
    confidence: Math.min(
      localResult.confidence,
      response.confidence
    ),
    engineMode: 'mock-ai',
    usedFallback: false,
    fallbackReason: '',
    simulated: true,
    externalTransmission: false
  };
}

// Simulate a structured AI response locally
async function generateMockResponse(localResult, signal) {
  checkCancellation(signal);

  return {
    title: localResult.title,
    dueDate: localResult.dueDate,
    dueTime: localResult.dueTime || '',
    priority: localResult.priority,
    category: localResult.category,
    confidence: 0.95
  };
}

// Main AI adapter
async function reasonWithAI({
  localResult,
  allowMockAi = false,
  signal = null,
  mockProvider = generateMockResponse
}) {
  checkCancellation(signal);

  if (!localResult || typeof localResult !== 'object') {
    throw new Error('Local extraction result is required.');
  }

  // Local reasoning remains the default.
  if (!allowMockAi) {
    return {
      ...localResult,
      engineMode: 'deterministic-fallback',
      usedFallback: true,
      fallbackReason: 'Mock AI mode is disabled.',
      externalTransmission: false
    };
  }

  try {
    const response = await mockProvider(
      localResult,
      signal
    );

    checkCancellation(signal);

    return validateAIResponse(response, localResult);

  } catch (error) {
    // Never continue execution after cancellation.
    checkCancellation(signal);

    return {
      ...localResult,
      engineMode: 'deterministic-fallback',
      usedFallback: true,
      fallbackReason: 'AI response failed or did not pass validation.',
      externalTransmission: false
    };
  }
}

module.exports = {
  reasonWithAI,
  validateAIResponse,
  generateMockResponse
};