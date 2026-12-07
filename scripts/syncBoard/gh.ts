/** Runs the GitHub CLI and returns its stdout. Tests stand in for it with a function that records commands. */
export type Gh = (args: string[]) => Promise<string>;

/** A Gh that runs `executable` (the real `gh` by default), failing with its stderr on a non-zero exit. */
export function ghRunner(executable = 'gh'): Gh {
  return async args => {
    const child = Bun.spawn([executable, ...args], { stdout: 'pipe', stderr: 'pipe' });
    const [stdout, stderr, exitCode] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);
    if (exitCode !== 0) {
      throw new Error(`${executable} ${args[0] ?? ''} failed (exit ${exitCode}): ${stderr.trim()}`);
    }
    return stdout;
  };
}
