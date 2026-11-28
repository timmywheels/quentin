/** Where a command writes: its output, its errors, and the folder its paths are shown from. */
interface Io {
  cwd: string;
  err: (text: string) => void;
  out: (text: string) => void;
}

export type { Io };
