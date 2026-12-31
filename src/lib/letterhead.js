import logo from "../assets/logo/takshaya-logo.png";

/*
  Shared Takshaya letterhead for printable documents (bill, purchase order, settlement statement).
  Opens a page and starts the browser's print dialog, where the person chooses "Save as PDF".
*/
export const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export function printDocument({ title, heading, metaHtml = "", bodyHtml, footer }) {
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>
  @page { size: A4; margin: 16mm; }
  body { font-family: Arial, Helvetica, sans-serif; color: #111; font-size: 13px; margin: 0; }
  .head { display: flex; justify-content: space-between; align-items: center; border-bottom: 3px solid #0b3d2e; padding-bottom: 12px; }
  .head img { height: 48px; }
  .head .co { text-align: right; font-size: 12px; line-height: 1.5; color: #333; }
  h1 { font-size: 20px; margin: 22px 0 4px; }
  .meta { color: #444; margin-bottom: 18px; line-height: 1.6; }
  table { width: 100%; border-collapse: collapse; }
  td, th { padding: 7px 4px; border-bottom: 1px solid #e3e3e3; text-align: left; }
  th { font-size: 12px; color: #555; text-transform: uppercase; letter-spacing: .04em; }
  td.r, th.r { text-align: right; white-space: nowrap; }
  tr.strong td { font-weight: 700; font-size: 14px; }
  tr.top td { border-top: 2px solid #111; }
  p { line-height: 1.5; }
  .foot { margin-top: 36px; border-top: 1px solid #ccc; padding-top: 10px; font-size: 11px; color: #555; }
</style></head><body>
  <div class="head">
    <img id="logo" src="${esc(new URL(logo, window.location.href).href)}" alt="Takshaya">
    <div class="co"><b>Takshaya</b><br>www.takshaya.com<br>support@takshaya.com</div>
  </div>
  <h1>${esc(heading)}</h1>
  <div class="meta">${metaHtml}</div>
  ${bodyHtml}
  <div class="foot">${esc(footer || "This document is computer generated and needs no signature.")}</div>
</body></html>`;

  const w = window.open("", "_blank");
  if (!w) return false;
  w.document.open();
  w.document.write(html);
  w.document.close();
  const go = () => { w.focus(); w.print(); };
  const img = w.document.getElementById("logo");
  if (img && !img.complete) { img.onload = go; img.onerror = go; } else { setTimeout(go, 200); }
  return true;
}
