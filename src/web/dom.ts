// Tạo phần tử DOM an toàn: mọi chữ đều gán bằng textContent (không dùng innerHTML).
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: { className?: string; text?: string; attrs?: Record<string, string> } = {},
  children: (Node | string)[] = [],
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (props.className) node.className = props.className;
  if (props.text !== undefined) node.textContent = props.text;
  for (const [k, v] of Object.entries(props.attrs ?? {})) node.setAttribute(k, v);
  for (const c of children) node.append(typeof c === "string" ? document.createTextNode(c) : c);
  return node;
}

export function $(id: string): HTMLElement {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Thiếu phần tử #${id}`);
  return node;
}

export function $as<T extends HTMLElement>(id: string, ctor: new () => T): T {
  const node = $(id);
  if (!(node instanceof ctor)) throw new Error(`#${id} sai loại phần tử`);
  return node;
}

let errorTimer = 0;
export function showError(message: string): void {
  const box = $("global-error");
  box.textContent = message;
  box.hidden = false;
  window.clearTimeout(errorTimer);
  errorTimer = window.setTimeout(() => (box.hidden = true), 8000);
}
