export function run(input) {
  const parts = input.parts.sort((a, b) => a.position - b.position);
  const text = parts.map(p => p.text).join(' ');
  return { text, parts: parts.length };
}
