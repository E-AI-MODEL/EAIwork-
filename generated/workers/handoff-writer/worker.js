export function run(input) {
  const { changes } = input;
  const close = [];
  const hold = [];
  const land = [];
  for (const change of changes) {
    if (change.allowed) {
      if (change.missing === 0) close.push(change.id);
      else land.push(change.id);
    } else hold.push(change.id);
  }
  return { close, hold, land };
}
