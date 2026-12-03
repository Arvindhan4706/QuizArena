function write(level, event, fields = {}) {
  const safeFields = { ...fields };
  for (const key of ['password', 'passwordHash', 'token', 'sessionToken', 'hostToken', 'signature', 'answerKey']) delete safeFields[key];
  process.stdout.write(`${JSON.stringify({ timestamp: new Date().toISOString(), level, event, ...safeFields })}\n`);
}

export const logger = {
  info(event, fields) { write('info', event, fields); },
  warn(event, fields) { write('warn', event, fields); },
  error(event, fields) { write('error', event, fields); },
};
