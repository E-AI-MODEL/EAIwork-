export function run(input) {
  const { required, delivered } = input;
  const missing = Array.from(new Set(required.filter(r => !delivered.includes(r)))).sort();
  const extra = Array.from(new Set(delivered.filter(d => !required.includes(d)))).sort();
  const met = missing.length === 0;
  return { missing, extra, met };
}
