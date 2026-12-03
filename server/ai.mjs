export class AIUnavailableError extends Error {
  constructor(message, statusCode = 503) {
    super(message);
    this.name = 'AIUnavailableError';
    this.statusCode = statusCode;
  }
}

export async function generateQuestionsWithAI(req) {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new AIUnavailableError(
      'AI draft generation requires GEMINI_API_KEY to be configured. Author or import your own questions instead.',
      503
    );
  }

  const sourceMaterial = req.notesText?.trim()
    ? `\nBase all questions strictly on these uploaded notes/document excerpt:\n"""\n${req.notesText.trim().slice(0, 8000)}\n"""`
    : '';

  const prompt = `You are an expert curriculum educator. Generate exactly ${req.count} multiple-choice educational quiz questions about "${req.topic}" in the subject "${req.subject}" with difficulty "${req.difficulty}".${sourceMaterial}
Return ONLY a valid JSON array of objects with this exact structure:
[
  {
    "prompt": "Question text here",
    "options": ["Option A", "Option B", "Option C", "Option D"],
    "correctIndex": 0,
    "explanation": "Clear educational explanation why this answer is correct",
    "hints": ["Helpful progressive hint without giving away the answer"],
    "timeLimit": 20
  }
]`;

  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${apiKey}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: 'application/json' },
      }),
    }
  );

  if (!response.ok) {
    throw new AIUnavailableError(
      `Gemini AI request failed with status ${response.status}. Try again later or author questions manually.`,
      response.status === 429 ? 429 : 503
    );
  }

  const json = await response.json();
  const text = json.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new AIUnavailableError('The AI provider returned an empty response.', 503);

  const parsed = JSON.parse(text);
  if (!Array.isArray(parsed) || parsed.length === 0) {
    throw new AIUnavailableError('The AI provider did not return any draft questions.', 503);
  }

  const questions = parsed.map((item, index) => {
    const options = Array.isArray(item.options) && item.options.length >= 2
      ? item.options.map((opt) => String(opt || '').trim()).filter(Boolean)
      : [];
    if (options.length < 2) {
      throw new AIUnavailableError(`Generated question ${index + 1} did not include valid answer choices.`, 502);
    }
    const correctIndex =
      Number.isInteger(item.correctIndex) && item.correctIndex >= 0 && item.correctIndex < options.length
        ? item.correctIndex
        : 0;
    return {
      prompt: String(item.prompt || '').trim(),
      options,
      correctIndex,
      explanation: String(item.explanation || '').trim(),
      hints: Array.isArray(item.hints) ? item.hints.map((h) => String(h || '').trim()).filter(Boolean) : [],
      timeLimit: Number.isInteger(item.timeLimit) && item.timeLimit >= 5 && item.timeLimit <= 120 ? item.timeLimit : 20,
    };
  });

  return { questions, source: 'gemini_ai', model: 'gemini-2.0-flash' };
}
