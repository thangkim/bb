import { PAGE_EVENT_NAME, PAGE_GLOBAL_KEY } from "./agentation.js";
import { REACT_RUNTIME_SOURCE } from "./react-runtime.generated.js";

export const BRIDGE_EXPRESSION = `(() => {
  const flag = "__bbAgentationBridge";
  if (globalThis[flag] === true) return true;
  globalThis[flag] = true;
  window.addEventListener(${JSON.stringify(PAGE_EVENT_NAME)}, (event) => {
    try {
      bb.postMessage(JSON.parse(event.detail));
    } catch {}
  });
  return true;
})()`;

export const STATE_EXPRESSION = `(() => {
  const instance = window[${JSON.stringify(PAGE_GLOBAL_KEY)}];
  return instance ? instance.state() : null;
})()`;

export const UNMOUNT_EXPRESSION = `(() => {
  const instance = window[${JSON.stringify(PAGE_GLOBAL_KEY)}];
  if (instance) instance.unmount();
  return null;
})()`;

export function buildMountExpression(
  agentationSource: string,
  version: string,
): string {
  return `(async () => {
  const KEY = ${JSON.stringify(PAGE_GLOBAL_KEY)};
  const EVENT = ${JSON.stringify(PAGE_EVENT_NAME)};
  const VERSION = ${JSON.stringify(version)};
  if (document.readyState === "loading") {
    await new Promise((resolve) =>
      document.addEventListener("DOMContentLoaded", resolve, { once: true }),
    );
  }
  const existing = window[KEY];
  if (existing && existing.version === VERSION) return existing.state();
  if (existing) existing.unmount();
  const deps = (() => {
    ${REACT_RUNTIME_SOURCE}
    return bbAgentationRuntime.default;
  })();
  const loaded = { exports: {} };
  (function (require, module, exports, process) {
${agentationSource}
  })(
    (name) => {
      const dep = deps[name];
      if (!dep) throw new Error("Agentation requires unsupported module " + name);
      return dep;
    },
    loaded,
    loaded.exports,
    { env: { NODE_ENV: "development" } },
  );
  const { Agentation, loadAnnotations } = loaded.exports;
  const STYLE_SELECTOR =
    "style[data-agentation-styles], style#feedback-freeze-styles, style#agentation-cursor";
  const adopted = new WeakSet();
  const adoptedSheets = [];
  const adoptBlockedStyles = () => {
    const containers = [document.head];
    for (const element of document.querySelectorAll(
      "agentation-toolbar, [data-agentation-portal]",
    )) {
      if (element.shadowRoot) containers.push(element.shadowRoot);
    }
    for (const container of containers) {
      if (!container) continue;
      for (const style of container.querySelectorAll(STYLE_SELECTOR)) {
        if (style.sheet || adopted.has(style)) continue;
        adopted.add(style);
        try {
          const sheet = new CSSStyleSheet();
          sheet.replaceSync(style.textContent || "");
          const owner = style.getRootNode();
          owner.adoptedStyleSheets = [...owner.adoptedStyleSheets, sheet];
          adoptedSheets.push({ owner, sheet });
        } catch {}
      }
    }
  };
  const onViolation = (event) => {
    if (String(event.violatedDirective).startsWith("style-src")) {
      setTimeout(adoptBlockedStyles, 0);
    }
  };
  document.addEventListener("securitypolicyviolation", onViolation);
  const emit = (message) =>
    window.dispatchEvent(new CustomEvent(EVENT, { detail: JSON.stringify(message) }));
  const readCount = () => {
    try {
      return loadAnnotations(window.location.pathname).length;
    } catch {
      return 0;
    }
  };
  let count = readCount();
  const setCount = (next) => {
    count = Math.max(0, next);
    emit({ type: "count", count });
  };
  const host = document.createElement("div");
  host.setAttribute("data-bb-agentation-root", "");
  (document.body || document.documentElement).appendChild(host);
  const root = deps["react-dom/client"].createRoot(host);
  root.render(
    deps.react.createElement(Agentation, {
      onAnnotationAdd: () => setCount(count + 1),
      onAnnotationDelete: () => setCount(count - 1),
      onAnnotationsClear: () => setCount(0),
      onSubmit: async (output, annotations) => {
        emit({
          type: "submit",
          output,
          count: annotations.length,
          url: window.location.href,
          title: document.title,
        });
        setCount(0);
      },
    }),
  );
  window[KEY] = {
    version: VERSION,
    state: () => ({ version: VERSION, count }),
    unmount: () => {
      root.unmount();
      host.remove();
      document.removeEventListener("securitypolicyviolation", onViolation);
      for (const { owner, sheet } of adoptedSheets) {
        owner.adoptedStyleSheets = owner.adoptedStyleSheets.filter(
          (candidate) => candidate !== sheet,
        );
      }
      delete window[KEY];
    },
  };
  emit({ type: "count", count });
  return window[KEY].state();
})()`;
}
