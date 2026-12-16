// Copies text through the main process, which needs no permission and no focus (#26).
export const COPIED_MS = 1500;
export const COPY_FAILED =
  "Couldn't copy to the clipboard. Select the text and press " + (window.drskilz?.mac ? "⌘C." : "Ctrl+C.");
let report: (message: string) => void = () => {};
export function onCopyFail(fn: (message: string) => void) {
  report = fn;
}
export async function copyText(text: string): Promise<boolean> {
  try {
    await window.drskilz.call("copy", text);
    return true;
  } catch {
    report(COPY_FAILED);
    return false;
  }
}
