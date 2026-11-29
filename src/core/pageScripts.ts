/**
 * JavaScript snippets injected into CDAsia web pages via webContents.executeJavaScript
 * (or WKWebView evaluateJavaScript in a future Swift shell).
 *
 * Pure strings with zero Electron dependencies.
 */

export interface Point {
  x: number
  y: number
}

export interface CheckboxCounts {
  total: number
  checked: number
}

export interface SelectAllResult extends CheckboxCounts {
  rect: Point | null
}

/**
 * Shared visibility helper. `:visible` does not exist outside Playwright, and CDAsia
 * keeps a hidden copy of the separate-opinions MUI dialog in the DOM.
 */
export const IS_VISIBLE_HELPER = `
  function isVisible(el) {
    if (!el) return false;
    const style = window.getComputedStyle(el);
    return (
      el.getClientRects().length > 0 &&
      style.display !== "none" &&
      style.visibility !== "hidden" &&
      style.opacity !== "0"
    );
  }
  function findVisibleDialog() {
    const dialogs = Array.from(document.querySelectorAll(".MuiDialog-root"));
    return dialogs.find(isVisible) || null;
  }
`

export const HAS_SEARCH_BOX = `Boolean(document.querySelector("#input-Number"))`

export const SEARCH_READY = `
  Boolean(document.querySelector("tbody tr")) ||
  /no (results|documents)|0 document/i.test(document.body?.innerText || "")
`

export const READ_ROWS = `
  Array.from(document.querySelectorAll("tbody tr"))
    .map((r, index) => {
      const cells = Array.from(r.querySelectorAll("td")).map((c) => c.innerText.trim());
      return {
        index,
        ref: cells[0] || "",
        title: cells[1] || "",
        date: cells[2] || "",
        len: cells.length
      };
    })
    .filter((r) => r.len >= 3)
    .map(({ index, ref, title, date }) => ({ index, ref, title, date }))
`

export function clickRowScript(index: number): string {
  return `(() => {
    const row = document.querySelectorAll("tbody tr")[${index}];
    if (!row) return null;
    row.scrollIntoView({ block: "center" });
    const rect = row.getBoundingClientRect();
    row.click();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  })()`
}

export const HAS_DOWNLOAD_BUTTON = `(() => {
  ${IS_VISIBLE_HELPER}
  return Array.from(document.querySelectorAll('[aria-label="download-button"]')).some(isVisible);
})()`

export const GET_DOWNLOAD_BUTTON_RECT = `(() => {
  ${IS_VISIBLE_HELPER}
  const btn = Array.from(document.querySelectorAll('[aria-label="download-button"]')).find(isVisible);
  if (!btn) return null;
  btn.scrollIntoView({ block: "center" });
  const r = btn.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
})()`

export const HAS_VISIBLE_DIALOG = `(() => {
  ${IS_VISIBLE_HELPER}
  return Boolean(findVisibleDialog());
})()`

export const GET_DIALOG_CHECKBOX_COUNT = `(() => {
  ${IS_VISIBLE_HELPER}
  const d = findVisibleDialog();
  return d ? d.querySelectorAll("input[type=checkbox]").length : 0;
})()`

export const READ_DIALOG_OPINIONS = `(() => {
  ${IS_VISIBLE_HELPER}
  const d = findVisibleDialog();
  if (!d) return [];
  return Array.from(d.querySelectorAll("tbody tr"))
    .slice(1)
    .map((r) => r.innerText.trim().replace(/\\s+/g, " "));
})()`

export const SELECT_ALL_OPINIONS = `(() => {
  ${IS_VISIBLE_HELPER}
  const d = findVisibleDialog();
  if (!d) return null;
  const cb = d.querySelector("#select-all-cb");
  if (!cb) return null;
  cb.scrollIntoView({ block: "center" });
  const r = cb.getBoundingClientRect();
  if (!cb.checked) cb.click();
  return {
    total: d.querySelectorAll("input[type=checkbox]").length,
    checked: d.querySelectorAll("input[type=checkbox]:checked").length,
    rect: { x: r.left + r.width / 2, y: r.top + r.height / 2 }
  };
})()`

export const GET_DIALOG_CHECKBOX_COUNTS = `(() => {
  ${IS_VISIBLE_HELPER}
  const d = findVisibleDialog();
  return d
    ? {
        total: d.querySelectorAll("input[type=checkbox]").length,
        checked: d.querySelectorAll("input[type=checkbox]:checked").length
      }
    : { total: 0, checked: 0 };
})()`

export const GET_ADD_OPINIONS_BUTTON_RECT = `(() => {
  ${IS_VISIBLE_HELPER}
  const d = findVisibleDialog();
  if (!d) return null;
  const btns = Array.from(d.querySelectorAll("button"));
  const btn = btns.find((b) =>
    /add selected opinions/i.test((b.innerText || b.textContent || "").trim())
  );
  if (!btn) return null;
  btn.scrollIntoView({ block: "center" });
  const r = btn.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
})()`
