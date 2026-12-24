export function run(input) {
  const subjects = new Map;
  input.statements.forEach(({subject, value}) => subjects.set(subject, (subjects.get(subject) || new Set).add(value)));
  const conflicting = [...subjects.entries()].filter(([_, values]) => values.size > 1).map(([subject]) => subject).sort();
  return { conflicting, subjects: subjects.size };
}
