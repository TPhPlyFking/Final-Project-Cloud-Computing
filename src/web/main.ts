const el = document.getElementById("health");
fetch("/api/health")
  .then((r) => r.json() as Promise<{ status: string }>)
  .then((d) => { if (el) el.textContent = `Máy chủ: ${d.status}`; })
  .catch(() => { if (el) el.textContent = "Không kết nối được máy chủ."; });
