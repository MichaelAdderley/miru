/** Removes anything personal from an error before it is stored: emails, links, IDs and every number. */
export function cleanError(error: unknown) {
  const { name, message, stack } = error instanceof Error ? error : { name: 'Error', message: String(error), stack: undefined };
  const summary = `${name}: ${message}`
    .replace(/\S+@\S+/g, '[email]')
    .replace(/\b(?:https?|file|exp|data|blob):\S+/gi, '[link]')
    .replace(/[A-Za-z0-9_-]{20,}(?:\.[A-Za-z0-9_-]+)*/g, '[id]')
    .replace(/\d+(?:[.,]\d+)*/g, '#')
    .slice(0, 300);
  // The first stack line repeats the raw message, so keep only the code locations.
  const frames = stack?.split('\n').filter((line) => /^\s*at /.test(line)).slice(0, 25);
  return { summary, stack: frames?.map((line) => line.trim().replace(/\(?(?:https?|file):\/\/\S*?([^/\s?]+)\?\S*?(:\d+:\d+)?\)?$/, '($1$2)')).join('\n') || null };
}
