// Cột "Nguồn": nguyên văn đoạn trích (lấy từ database), tên file, số trang.
import { $, el } from "./dom";
import { prefersReducedMotion } from "./typewriter";
import type { Citation } from "./types";

export function renderSources(citations: Citation[]): void {
  const list = $("source-list");
  list.replaceChildren();
  $("sources-empty").hidden = citations.length > 0;
  for (const c of citations) {
    list.append(
      el("li", { className: "source", attrs: { id: `source-${c.n}` } }, [
        el("div", { className: "source-head", text: `[${c.n}] ${c.title} · trang ${c.page}` }),
        el("div", { className: "source-mark" }, [el("p", { className: "source-text", text: c.content })]),
        el("span", { className: "muted small", text: `Độ tương đồng: ${(c.similarity * 100).toFixed(0)}%` }),
      ]),
    );
  }
}

export function highlightSource(n: number): void {
  document.querySelectorAll(".source.highlight").forEach((e) => e.classList.remove("highlight"));
  const target = document.getElementById(`source-${n}`);
  if (!target) return;
  target.classList.add("highlight");
  target.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "nearest" });
}
