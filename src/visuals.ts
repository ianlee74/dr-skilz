import type { NodeViewConstructor } from "@milkdown/kit/prose/view";
import type { Options } from "./editor";
import { copyText, COPIED_MS } from "./copy";
let sequence = 0;
export function previews(o: Options) {
  const pending = new Set<Promise<void>>();
  function run(dom: HTMLElement, task: () => Promise<void>) {
    dom.title = "Double-click to edit source";
    dom.ondblclick = o.raw;
    const p = task()
      .catch(() => {
        dom.title = "Unable to render. Double-click to edit source.";
      })
      .finally(() => pending.delete(p));
    pending.add(p);
    return { dom, ignoreMutation: () => true };
  }
  const math: NodeViewConstructor = (node) => {
    const display = node.type.name === "math";
    const dom = document.createElement(display ? "div" : "span");
    dom.textContent = node.attrs.value;
    return run(dom, async () => {
      const [{ default: katex }] = await Promise.all([
        import("katex"),
        import("katex/dist/katex.min.css"),
      ]);
      katex.render(node.attrs.value, dom, {
        displayMode: display,
        throwOnError: false,
        trust: false,
      });
    });
  };
  const views: Record<string, NodeViewConstructor> = {
    math,
    inlineMath: math,
    image(node) {
      const dom = document.createElement("img");
      dom.alt = node.attrs.alt || "Image";
      try {
        const u = new URL(node.attrs.src, o.base || "markasset://empty/");
        if (["markasset:", "data:"].includes(u.protocol)) dom.src = u.href;
      } catch {}
      return { dom };
    },
    frontmatter(node) {
      const value = String(node.attrs.value),
        dom = document.createElement("div"),
        head = document.createElement("div"),
        body = document.createElement("div"),
        pre = document.createElement("pre");
      dom.className = "fence frontmatter";
      dom.spellcheck = false;
      head.textContent = "Frontmatter";
      pre.textContent = value;
      body.append(pre);
      dom.append(head, body);
      return run(dom, async () => {
        if (!value.trim()) {
          pre.textContent = "(empty)";
          pre.className = "empty";
          return;
        }
        const light =
          getComputedStyle(document.documentElement).colorScheme === "light";
        const { codeToHtml } = await import("shiki/bundle/web");
        body.innerHTML = await codeToHtml(value, {
          lang: "yaml",
          theme: light ? "github-light" : "github-dark",
        });
      });
    },
    code_block(node) {
      const dom = document.createElement("div"),
        body = document.createElement("div"),
        pre = document.createElement("pre");
      const code = node.textContent,
        lang = String(node.attrs.language || "text").toLowerCase();
      dom.className = "fence";
      dom.spellcheck = false;
      pre.textContent = code;
      body.append(pre);
      if (lang !== "mermaid") {
        const head = document.createElement("div"),
          copy = document.createElement("button");
        head.textContent = lang;
        copy.textContent = "Copy";
        let flashTimer = 0;
        // Keep the click away from ProseMirror's selection and the fence's double-click-to-edit.
        copy.onmousedown = (e) => e.preventDefault();
        copy.ondblclick = (e) => e.stopPropagation();
        copy.onclick = async (e) => {
          e.stopPropagation();
          if (!(await copyText(code))) return;
          copy.textContent = "Copied";
          clearTimeout(flashTimer);
          flashTimer = window.setTimeout(() => {
            if (copy.isConnected) copy.textContent = "Copy";
          }, COPIED_MS);
        };
        head.append(copy);
        dom.append(head);
      }
      dom.append(body);
      const view = run(dom, async () => {
        const light =
          getComputedStyle(document.documentElement).colorScheme === "light";
        if (lang === "mermaid") {
          const { default: mermaid } = await import("mermaid");
          mermaid.initialize({
            startOnLoad: false,
            securityLevel: "strict",
            theme: light ? "default" : "dark",
            flowchart: { htmlLabels: false },
            suppressErrorRendering: true,
          });
          const result = await mermaid.render("graph" + ++sequence, code);
          body.innerHTML = result.svg;
        } else {
          const { codeToHtml } = await import("shiki/bundle/web");
          body.innerHTML = await codeToHtml(code, {
            lang,
            theme: light ? "github-light" : "github-dark",
          });
        }
      });
      // Events on the Copy button are the button's, not the editor's.
      return {
        ...view,
        stopEvent: (e: Event) => e.target instanceof HTMLButtonElement,
      };
    },
  };
  return { views, ready: () => Promise.all([...pending]) };
}
