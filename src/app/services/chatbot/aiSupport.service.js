'use strict';

function isConfigured() {
  return Boolean(process.env.OPENAI_API_KEY?.trim());
}

async function answerQuestion({ question, history = [] }) {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) throw new Error('OPENAI_API_KEY must be configured for AI support.');
  if (typeof question !== 'string' || !question.trim() || question.length > 4000) {
    throw new Error('AI support question must contain 1 to 4000 characters.');
  }
  const messages = [
    {
      role: 'system',
      content:
        "You are Krishivan farming and service support. Answer in the user's language. Give clear, practical guidance about farming and Krishivan farmer services. Ask for missing context instead of guessing. Never claim that a farmer, order, upload, or requirement was saved unless the application confirms it. For pesticide, fertilizer, or other safety-critical recommendations, do not invent dosage; advise following the product label and consulting a qualified local agriculture expert.",
    },
    ...history
      .filter(
        (message) =>
          ['user', 'assistant'].includes(message?.role) &&
          typeof message.content === 'string' &&
          message.content.trim(),
      )
      .slice(-8)
      .map((message) => ({ role: message.role, content: message.content.slice(0, 4000) })),
    { role: 'user', content: question.trim() },
  ];
  const model = process.env.OPENAI_AI_SUPPORT_MODEL?.trim() || 'gpt-4o-mini';
  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ model, temperature: 0.3, max_tokens: 600, messages }),
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok) {
    throw new Error(`OpenAI AI support failed with HTTP ${response.status}.`);
  }
  const result = await response.json();
  const answer = result?.choices?.[0]?.message?.content;
  if (typeof answer !== 'string' || !answer.trim()) {
    throw new Error('OpenAI AI support returned no answer.');
  }
  return { text: answer.trim(), model };
}

module.exports = { isConfigured, answerQuestion };
