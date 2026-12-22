// Small "?" buttons that explain a feature in plain words, beside it. Click (or Enter) opens a
// short note under the button; a click anywhere else, Escape or another "?" closes it.
let open = null;
function close() {
  if (!open) return;
  open.pop.remove();
  open.button.setAttribute("aria-expanded", "false");
  open.button.removeAttribute("aria-describedby");
  open = null;
}
export { close as closeHelp };
function show(button) {
  if (open?.button === button) return close();
  close();
  const pop = document.createElement("div");
  pop.className = "help-pop";
  pop.setAttribute("role", "tooltip");
  pop.id = "help-pop";
  pop.textContent = button.dataset.help;
  // A note in a modal must be in that modal's top layer, not behind its backdrop.
  (button.closest("dialog") || document.body).append(pop);
  if (pop.showPopover) { pop.popover = "manual"; pop.showPopover(); }
  const r = button.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight;
  const left = Math.max(12, Math.min(innerWidth - w - 12, r.left + r.width / 2 - w / 2));
  const below = r.bottom + 8 + h < innerHeight - 12;
  pop.style.left = left + "px";
  pop.style.top = Math.max(12, Math.min(innerHeight - h - 12, below ? r.bottom + 8 : r.top - 8 - h)) + "px";
  button.setAttribute("aria-expanded", "true");
  button.setAttribute("aria-describedby", pop.id);
  open = { button, pop };
}
/** A "?" button for `text`. */
export function helpButton(text) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "help";
  b.textContent = "?";
  b.dataset.help = text;
  b.setAttribute("aria-label", "What is this?");
  b.setAttribute("aria-expanded", "false");
  return b;
}
document.addEventListener("click", (e) => {
  const b = e.target.closest?.(".help");
  if (b) { e.preventDefault(); e.stopPropagation(); show(b); return; }
  if (!e.target.closest?.(".help-pop")) close();
}, true);
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && open) { e.preventDefault(); e.stopPropagation(); close(); }
}, true);
for (const b of document.querySelectorAll(".help")) {
  const subject = b.previousElementSibling?.firstChild?.textContent?.trim();
  if (!b.hasAttribute("aria-label")) b.setAttribute("aria-label", subject ? "Help: " + subject : "What is this?");
  b.setAttribute("aria-expanded", "false");
}
addEventListener("resize", close);
addEventListener("scroll", close, true);
