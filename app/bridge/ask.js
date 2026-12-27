// Yes/No and "type a name" boxes. The built-in ones don't wait for an answer in a desktop window,
// which would delete things even after Cancel.
let queue = Promise.resolve();
const box = (message, { input = null, yes = "OK", danger = false }) => new Promise((done) => {
  const back = document.createElement("div");
  back.className = "ask-back";
  back.innerHTML = `<form class="askbox" role="dialog" aria-modal="true"><p></p>${input == null ? "" : '<input class="in" autocomplete="off">'}<div class="ask-foot"><button type="button" class="btn" data-no>Cancel</button><button class="btn ${danger ? "danger" : "primary"}"></button></div></form>`;
  const form = back.firstChild, field = form.querySelector("input"), before = document.activeElement;
  form.querySelector("p").textContent = message;
  form.querySelector("button:not([data-no])").textContent = yes;
  const end = (v) => { removeEventListener("keydown", keys, true); back.remove(); before?.focus?.(); done(v); };
  const no = () => end(input == null ? false : null);
  const keys = (e) => {
    e.stopPropagation();
    if (e.key === "Escape") { e.preventDefault(); no(); }
    if (e.key === "Tab") {
      const all = [...form.querySelectorAll("input, button")], i = all.indexOf(document.activeElement);
      e.preventDefault();
      all[(i + (e.shiftKey ? -1 : 1) + all.length) % all.length].focus();
    }
  };
  addEventListener("keydown", keys, true);
  form.onsubmit = (e) => { e.preventDefault(); end(input == null ? true : field.value); };
  form.querySelector("[data-no]").onclick = no;
  back.onmousedown = (e) => { if (e.target === back) no(); };
  document.body.append(back);
  if (field) { field.value = input; field.select(); field.focus(); } else form.querySelector(danger ? "[data-no]" : "button:not([data-no])").focus();
});
const turn = (fn) => (queue = queue.then(fn, fn));
export const askYes = (message, yes = "Delete") => turn(() => box(message, { yes, danger: true }));
export const askText = (message, start = "") => turn(() => box(message, { input: start }));
