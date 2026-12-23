export function run(input) {
  const { phases } = input;
  let done = 0;
  let total = 0;
  const open = [];

  phases.forEach(phase => {
    if (phase.done < phase.total) {
      open.push(phase.name);
    }
    done += phase.done;
    total += phase.total;
  });

  return { done, total, open };
}
