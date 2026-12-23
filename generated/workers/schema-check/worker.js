export function run(input) {
  const wrong = input.fields.filter(f => f.actual !== f.expected);
  return { valid: wrong.length === 0, wrong: wrong.map(f => f.name) };
}
