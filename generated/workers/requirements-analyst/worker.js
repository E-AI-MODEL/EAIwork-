export function run(input) {
  const ids = new Set();
  const unchecked = [];
  let checked = 0;
  for (const req of input.requirements) {
    if (ids.has(req.id)) throw new Error('invalid input');
    ids.add(req.id);
    if (req.hasCheck) checked++;
    else unchecked.push(req.id);
  }
  return { unchecked, checked };
}
