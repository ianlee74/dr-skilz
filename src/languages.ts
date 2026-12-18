import type { Extension } from "@codemirror/state";

/** CodeMirror language support for a code language id (see codeLanguage in model.ts), loaded on demand. */
export async function loadLanguage(id: string): Promise<Extension> {
  switch (id) {
    case "typescript":
    case "tsx":
    case "javascript":
    case "jsx": {
      const { javascript } = await import("@codemirror/lang-javascript");
      return javascript({ typescript: id === "typescript" || id === "tsx", jsx: id === "tsx" || id === "jsx" });
    }
    case "html":
      return (await import("@codemirror/lang-html")).html();
    case "css":
      return (await import("@codemirror/lang-css")).css();
    case "json":
    case "jsonc":
    case "yaml":
    case "python":
    case "shell": {
      const [{ StreamLanguage }, modes] = await Promise.all([import("@codemirror/language"), import("./modes")]);
      return StreamLanguage.define(modes[id === "jsonc" ? "json" : id] as Parameters<typeof StreamLanguage.define>[0]);
    }
    default:
      return [];
  }
}
