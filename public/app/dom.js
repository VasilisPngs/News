import { t } from "./i18n.js";
import { DETERMINATE, INDETERMINATE } from "./shapes.js";

export function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === null || value === undefined) continue;
    if (value === false && typeof node[key] !== "boolean") continue;
    if (key === "class") node.className = value;
    else if (key === "text") node.textContent = value;
    else if (key === "style" && typeof value === "object") Object.assign(node.style, value);
    else if (key.startsWith("on") && typeof value === "function") node.addEventListener(key.slice(2).toLowerCase(), value);
    else if (key in node) node[key] = value;
    else node.setAttribute(key, value);
  }
  append(node, children);
  return node;
}

function append(node, children) {
  for (const child of [].concat(children)) {
    if (child === null || child === undefined || child === false || child === "") continue;
    node.append(child.nodeType ? child : document.createTextNode(String(child)));
  }
  return node;
}

function svg(tag, props = {}, children = []) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [key, value] of Object.entries(props)) node.setAttribute(key, value);
  for (const child of [].concat(children)) node.append(child);
  return node;
}

const ICONS = {
  check: "m382-354 339-339q12-12 28-12t28 12q12 12 12 28.5T777-636L410-268q-12 12-28 12t-28-12L182-440q-12-12-11.5-28.5T183-497q12-12 28.5-12t28.5 12l142 143Z",
  add: "M440-440H240q-17 0-28.5-11.5T200-480q0-17 11.5-28.5T240-520h200v-200q0-17 11.5-28.5T480-760q17 0 28.5 11.5T520-720v200h200q17 0 28.5 11.5T760-480q0 17-11.5 28.5T720-440H520v200q0 17-11.5 28.5T480-200q-17 0-28.5-11.5T440-240v-200Z",
  back: "m313-440 196 196q12 12 11.5 28T508-188q-12 11-28 11.5T452-188L188-452q-6-6-8.5-13t-2.5-15q0-8 2.5-15t8.5-13l264-264q11-11 27.5-11t28.5 11q12 12 12 28.5T508-715L313-520h447q17 0 28.5 11.5T800-480q0 17-11.5 28.5T760-440H313Z",
  trash: "M280-120q-33 0-56.5-23.5T200-200v-520q-17 0-28.5-11.5T160-760q0-17 11.5-28.5T200-800h160q0-17 11.5-28.5T400-840h160q17 0 28.5 11.5T600-800h160q17 0 28.5 11.5T800-760q0 17-11.5 28.5T760-720v520q0 33-23.5 56.5T680-120H280Zm148.5-171.5Q440-303 440-320v-280q0-17-11.5-28.5T400-640q-17 0-28.5 11.5T360-600v280q0 17 11.5 28.5T400-280q17 0 28.5-11.5Zm160 0Q600-303 600-320v-280q0-17-11.5-28.5T560-640q-17 0-28.5 11.5T520-600v280q0 17 11.5 28.5T560-280q17 0 28.5-11.5Z",
  grip: "M200-360q-17 0-28.5-11.5T160-400q0-17 11.5-28.5T200-440h560q17 0 28.5 11.5T800-400q0 17-11.5 28.5T760-360H200Zm0-160q-17 0-28.5-11.5T160-560q0-17 11.5-28.5T200-600h560q17 0 28.5 11.5T800-560q0 17-11.5 28.5T760-520H200Z",
  bookmark: "m480-240-168 72q-40 17-76-6.5T200-241v-519q0-33 23.5-56.5T280-840h400q33 0 56.5 23.5T760-760v519q0 43-36 66.5t-76 6.5l-168-72Zm0-88 200 86v-518H280v518l200-86Zm0-432H280h400-200Z",
  bookmarkFilled: "m480-240-168 72q-40 17-76-6.5T200-241v-519q0-33 23.5-56.5T280-840h400q33 0 56.5 23.5T760-760v519q0 43-36 66.5t-76 6.5l-168-72Z",
  sparkles: "m706-706-70-32q-6-3-8.5-8t-2.5-10q0-5 2.5-10t8.5-8l70-32 32-70q3-6 8-9t10-3q5 0 10 3t8 9l32 70 70 32q6 3 9 8t3 10q0 5-3 10t-9 8l-70 32-32 70q-3 6-8 8.5t-10 2.5q-5 0-10-2.5t-8-8.5l-32-70ZM260-380l-160-73q-9-4-13-11.5T83-480q0-8 4-15.5t13-11.5l160-73 73-160q4-9 11.5-13t15.5-4q8 0 15.5 4t11.5 13l73 160 160 73q9 4 13 11.5t4 15.5q0 8-4 15.5T620-453l-160 73-73 160q-4 9-11.5 13t-15.5 4q-8 0-15.5-4T333-220l-73-160Zm100 26 40-86 86-40-86-40-40-86-40 86-86 40 86 40 40 86Zm350 204-70-32q-6-3-9-8t-3-10q0-5 3-10t9-8l70-32 32-70q3-6 8-9t10-3q5 0 10 3t8 9l32 70 70 32q6 3 9 8t3 10q0 5-3 10t-9 8l-70 32-32 70q-3 6-8 9t-10 3q-5 0-10-3t-8-9l-32-70ZM360-480Z",
  news: "M160-120q-33 0-56.5-23.5T80-200v-560q0-33 23.5-56.5T160-840h640q33 0 56.5 23.5T880-760v560q0 33-23.5 56.5T800-120H160Zm0-80h640v-560H160v560Zm120-80h400q17 0 28.5-11.5T720-320q0-17-11.5-28.5T680-360H280q-17 0-28.5 11.5T240-320q0 17 11.5 28.5T280-280Zm0-160h80q17 0 28.5-11.5T400-480v-160q0-17-11.5-28.5T360-680h-80q-17 0-28.5 11.5T240-640v160q0 17 11.5 28.5T280-440Zm240 0h160q17 0 28.5-11.5T720-480q0-17-11.5-28.5T680-520H520q-17 0-28.5 11.5T480-480q0 17 11.5 28.5T520-440Zm0-160h160q17 0 28.5-11.5T720-640q0-17-11.5-28.5T680-680H520q-17 0-28.5 11.5T480-640q0 17 11.5 28.5T520-600ZM160-200v-560 560Z",
  thumbDown: "M120-320q-32 0-56-24t-24-56v-80q0-7 1.5-15t4.5-15l120-282q9-20 30-34t44-14h320q33 0 56.5 23.5T640-760v407q0 16-6.5 30.5T616-297L399-81q-15 14-35.5 17T324-71q-19-10-27.5-28t-3.5-37l45-184H120Zm680-520q33 0 56.5 23.5T880-760v360q0 33-23.5 56.5T800-320q-33 0-56.5-23.5T720-400v-360q0-33 23.5-56.5T800-840Z",
  refresh: "M480-160q-134 0-227-93t-93-227q0-134 93-227t227-93q69 0 132 28.5T720-690v-70q0-17 11.5-28.5T760-800q17 0 28.5 11.5T800-760v200q0 17-11.5 28.5T760-520H560q-17 0-28.5-11.5T520-560q0-17 11.5-28.5T560-600h128q-32-56-87.5-88T480-720q-100 0-170 70t-70 170q0 100 70 170t170 70q68 0 124.5-34.5T692-367q8-14 22.5-19.5t29.5-.5q16 5 23 21t-1 30q-41 80-117 128t-169 48Z",
  arrowUp: "M440-647 244-451q-12 12-28 11.5T188-452q-11-12-11.5-28t11.5-28l264-264q6-6 13-8.5t15-2.5q8 0 15 2.5t13 8.5l264 264q11 11 11 27.5T772-452q-12 12-28.5 12T715-452L520-647v447q0 17-11.5 28.5T480-160q-17 0-28.5-11.5T440-200v-447Z",
  arrowDown: "M440-313v-447q0-17 11.5-28.5T480-800q17 0 28.5 11.5T520-760v447l196-196q12-12 28-11.5t28 12.5q11 12 11.5 28T772-452L508-188q-6 6-13 8.5t-15 2.5q-8 0-15-2.5t-13-8.5L188-452q-11-11-11-27.5t11-28.5q12-12 28.5-12t28.5 12l195 195Z",
  bookmarkRemove: "M640-680q-17 0-28.5-11.5T600-720q0-17 11.5-28.5T640-760h160q17 0 28.5 11.5T840-720q0 17-11.5 28.5T800-680H640ZM480-240l-168 72q-40 17-76-6.5T200-241v-519q0-33 23.5-56.5T280-840h200q17 0 28.5 11.5T520-800q0 17-11.5 28.5T480-760H280v518l200-86 200 86v-238q0-17 11.5-28.5T720-520q17 0 28.5 11.5T760-480v239q0 43-36 66.5t-76 6.5l-168-72Zm0-520H280h240-40Z",
  search: "M380-320q-109 0-184.5-75.5T120-580q0-109 75.5-184.5T380-840q109 0 184.5 75.5T640-580q0 44-14 83t-38 69l224 224q11 11 11 28t-11 28q-11 11-28 11t-28-11L532-372q-30 24-69 38t-83 14Zm0-80q75 0 127.5-52.5T560-580q0-75-52.5-127.5T380-760q-75 0-127.5 52.5T200-580q0 75 52.5 127.5T380-400Z",
  close: "M480-424 284-228q-11 11-28 11t-28-11q-11-11-11-28t11-28l196-196-196-196q-11-11-11-28t11-28q11-11 28-11t28 11l196 196 196-196q11-11 28-11t28 11q11 11 11 28t-11 28L536-480l196 196q11 11 11 28t-11 28q-11 11-28 11t-28-11L480-424Z",
  pencil: "M160-120q-17 0-28.5-11.5T120-160v-97q0-16 6-30.5t17-25.5l505-504q12-11 26.5-17t30.5-6q16 0 31 6t26 18l55 56q12 11 17.5 26t5.5 30q0 16-5.5 30.5T817-647L313-143q-11 11-25.5 17t-30.5 6h-97Zm544-528 56-56-56-56-56 56 56 56Z"
};

export const icon = (name) => svg("svg", { class: "icon", viewBox: "0 -960 960 960", "data-icon": name, "aria-hidden": "true" }, svg("path", { d: ICONS[name] }));

export const iconButton = (name, label, onClick, props = {}) => el("button", { class: "icon-btn", type: "button", ariaLabel: label, onclick: onClick, ...props }, icon(name));

export const glide = () => (matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth");

const PRESSABLE = ".icon-btn, .btn, .fab, .chip, .list-item.action, label.list-item, .menu-item, .nav-item, .article-link, .manage > .grow";
const TOUCH_SLOP = 8;

function ripple(host, x, y) {
  const layer = host.querySelector(":scope > .ripple") || host.appendChild(el("span", { class: "ripple" }));
  const box = layer.getBoundingClientRect();
  const radius = Math.hypot(box.width, box.height) / 2 + 10;
  const timing = (duration, easing = "linear") => ({ duration: matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : duration, easing, fill: "forwards" });
  const wave = layer.appendChild(el("span", { style: { width: `${radius * 2}px`, height: `${radius * 2}px` } }));
  const grow = wave.animate({ scale: [(Math.max(box.width, box.height) * 0.3) / radius, 1] }, timing(225, "cubic-bezier(0.4, 0, 0.2, 1)"));
  const cx = Math.min(Math.max(x - box.left, 0), box.width);
  const cy = Math.min(Math.max(y - box.top, 0), box.height);
  wave.animate({ translate: [`${cx - radius}px ${cy - radius}px`, `${box.width / 2 - radius}px ${box.height / 2 - radius}px`] }, timing(225));
  const appear = wave.animate({ opacity: [0, 0.1] }, timing(75));
  return () => {
    appear.finish();
    grow.finished.then(() => wave.animate({ opacity: [0.1, 0] }, timing(150)).finished).then(() => wave.remove());
  };
}

addEventListener("pointerdown", (event) => {
  const target = event.button ? null : event.target.closest(PRESSABLE);
  if (!target || target.matches(":disabled")) return;
  const host = target.matches(".nav-item") ? (matchMedia("(width >= 1600px)").matches ? target : target.querySelector(".nav-indicator")) : target.matches(".manage > .grow, .article-link") ? target.parentElement : target;
  const stop = new AbortController();
  let release = null;
  let timer = 0;
  const start = () => (release ??= ripple(host, event.clientX, event.clientY));
  const end = (pressed) => {
    stop.abort();
    clearTimeout(timer);
    if (pressed) start();
    release?.();
  };
  const own = (handler) => (other) => other.pointerId === event.pointerId && handler(other);
  addEventListener("pointerup", own(() => end(true)), { signal: stop.signal });
  addEventListener("pointercancel", own(() => end(false)), { signal: stop.signal });
  addEventListener("pointermove", own((other) => Math.hypot(other.clientX - event.clientX, other.clientY - event.clientY) > TOUCH_SLOP && end(false)), { signal: stop.signal });
  if (event.pointerType === "touch" && host.closest(".view")) timer = setTimeout(start, 100);
  else start();
});

const FOCUSABLE = "button:not(:disabled), a[href]:not([role=tab]), input:not(:disabled)";

const focusables = (node) => [...node.querySelectorAll(FOCUSABLE)];

export function keepFocus(scope, work) {
  const active = document.activeElement;
  const row = active.closest("[data-key]");
  const spot = focusables(scope).indexOf(active);
  const inner = row ? focusables(row).indexOf(active) : -1;
  work();
  if (spot < 0 || (document.activeElement !== document.body && document.activeElement.isConnected)) return;
  const twin = row && scope.querySelector(`[data-key="${CSS.escape(row.dataset.key)}"]`);
  const items = focusables(twin || scope);
  items[Math.min(twin ? inner : spot, items.length - 1)]?.focus({ preventScroll: true });
}

let ids = 0;
const uid = () => `id-${++ids}`;

function announce(message) {
  ([...document.querySelectorAll("dialog:modal")].pop() || document).ariaNotify(message);
}

let tip = null;
let tipTimer = 0;

function hideTip() {
  clearTimeout(tipTimer);
  if (tip) tip.remove();
  tip = null;
}

function showTip(target) {
  hideTip();
  if (!target.isConnected) return;
  const node = el("div", {
    class: "tooltip",
    popover: "hint",
    ariaHidden: "true",
    text: target.ariaLabel,
    ontoggle: (event) => {
      if (event.newState === "closed") {
        node.remove();
        if (tip === node) tip = null;
      }
    }
  });
  tip = node;
  document.body.append(node);
  node.showPopover({ source: target });
}

function tipTarget(node) {
  const target = node.closest(".icon-btn[aria-label], .fab[aria-label]");
  if (!target || target.ariaExpanded === "true") return null;
  const label = target.querySelector(".fab-label");
  if (label && getComputedStyle(label).display !== "none") return null;
  return target;
}

export function startTooltips() {
  document.addEventListener("pointerover", (event) => {
    const target = event.pointerType === "mouse" ? tipTarget(event.target) : null;
    if (!target || target.contains(event.relatedTarget)) return;
    clearTimeout(tipTimer);
    tipTimer = setTimeout(() => showTip(target), 500);
  });
  document.addEventListener("pointerout", (event) => {
    const target = event.target.closest(".icon-btn, .fab");
    if (target && !target.contains(event.relatedTarget)) hideTip();
  });
  document.addEventListener("focusin", (event) => {
    const target = event.target.matches(":focus-visible") ? tipTarget(event.target) : null;
    if (!target) return;
    clearTimeout(tipTimer);
    tipTimer = setTimeout(() => {
      if (document.activeElement === target && target.matches(":focus-visible") && tipTarget(target)) showTip(target);
    }, 0);
  });
  document.addEventListener("focusout", hideTip);
  document.addEventListener("pointerdown", hideTip, true);
  addEventListener("scroll", hideTip, { capture: true, passive: true });
}

const ARROWS = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 };

export function startArrowKeys() {
  document.addEventListener("keydown", (event) => {
    const step = ARROWS[event.key];
    if (!step || event.altKey || event.ctrlKey || event.metaKey || event.target.matches("input[type=text], input[type=search]")) return;
    const group = event.target.closest(".list, .chips");
    if (!group) return;
    const items = [...group.querySelectorAll("button:not(:disabled), a[href], input:not(:disabled)")].filter((node) => node.closest(".list, .chips") === group);
    const index = items.indexOf(event.target);
    if (index < 0) return;
    event.preventDefault();
    items[(index + step + items.length) % items.length].focus();
  });
}

const MORPH_MS = 650;
const SPRING_MS = 297;
const TURN_MS = 4666;
const SCALE = 0.038;

function settle(seconds) {
  const omega = Math.sqrt(200);
  const decay = 0.6 * omega;
  const damped = omega * 0.8;
  return 1 - Math.exp(-decay * seconds) * (Math.cos(damped * seconds) + (decay / damped) * Math.sin(damped * seconds));
}

function morph(path, pairs, progress, rotation) {
  const points = [];
  for (let index = 0; index < pairs.length; index += 12) {
    for (let offset = index; offset < index + 6; offset += 1) points.push(Math.round(pairs[offset] + (pairs[offset + 6] - pairs[offset]) * progress));
  }
  const xs = points.filter((_, index) => index % 2 === 0);
  const ys = points.filter((_, index) => index % 2 === 1);
  let d = `M${points[0]} ${points[1]}`;
  for (let index = 0; index < points.length; index += 6) {
    const next = (index + 6) % points.length;
    d += `C${points.slice(index + 2, index + 6).join(" ")} ${points[next]} ${points[next + 1]}`;
  }
  path.setAttribute("d", `${d}Z`);
  path.setAttribute("transform", `rotate(${rotation} 24 24) translate(${24 - ((Math.min(...xs) + Math.max(...xs)) * SCALE) / 2} ${24 - ((Math.min(...ys) + Math.max(...ys)) * SCALE) / 2}) scale(${SCALE})`);
}

export function loadingIndicator({ contained = false, progress = null } = {}) {
  const path = svg("path");
  const node = el("div", { class: contained ? "loading-indicator contained" : "loading-indicator", role: "progressbar", ariaLabel: t("loading") }, svg("svg", { viewBox: "0 0 48 48" }, path));
  if (progress !== null) {
    node.progress = (value) => {
      const amount = Math.min(1, Math.max(0, value));
      morph(path, DETERMINATE, amount, -amount * 180);
    };
    node.progress(progress);
    return node;
  }
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
    morph(path, INDETERMINATE[0], 0, 0);
    return node;
  }
  let started = 0;
  const draw = (now) => {
    if (!node.isConnected && started) return;
    started ||= now;
    const elapsed = now - started;
    const step = Math.floor(elapsed / MORPH_MS);
    const time = elapsed % MORPH_MS;
    const amount = time < SPRING_MS ? settle(time / 1000) : 1;
    morph(path, INDETERMINATE[step % INDETERMINATE.length], amount, (step + amount + 1) * 90 + ((elapsed % TURN_MS) / TURN_MS) * 360);
    requestAnimationFrame(draw);
  };
  requestAnimationFrame(draw);
  return node;
}

export const loading = () => el("div", { class: "loading" }, loadingIndicator());

export function sortable(list, onSort) {
  const keyed = () => [...list.children].filter((child) => child.dataset.key);
  let dragged = null;
  let sortTimer = 0;
  list.addEventListener("click", (event) => {
    const handle = event.target.closest(".drag-handle");
    if (!handle) return;
    if (dragged === handle) {
      dragged = null;
      return;
    }
    const rows = keyed();
    const row = rows.find((child) => child.contains(handle));
    const from = rows.indexOf(row);
    const move = (to) => {
      const keys = rows.map((node) => node.dataset.key);
      keys.splice(to, 0, keys.splice(from, 1)[0]);
      onSort(keys);
    };
    popMenu(handle, [
      [
        { icon: "arrowUp", label: t("moveUp"), disabled: from === 0, onSelect: () => move(from - 1) },
        { icon: "arrowDown", label: t("moveDown"), disabled: from === rows.length - 1, onSelect: () => move(from + 1) }
      ]
    ]);
  });
  list.addEventListener("pointerdown", (event) => {
    const handle = event.target.closest(".drag-handle");
    if (!handle || event.button > 0) return;
    event.preventDefault();
    clearTimeout(sortTimer);
    dragged = null;
    const rows = keyed();
    const row = rows.find((child) => child.contains(handle));
    const from = rows.indexOf(row);
    if (from < 0) return;
    const gap = parseFloat(getComputedStyle(list).rowGap || 0);
    const boxes = rows.map((item) => item.getBoundingClientRect());
    const step = boxes[from].height + gap;
    const minDy = boxes[0].top - boxes[from].top;
    const maxDy = boxes[rows.length - 1].bottom - boxes[from].bottom;
    const startY = event.clientY;
    const startScroll = scrollY;
    let pointerY = startY;
    let to = from;
    let frame = 0;
    let started = false;
    const offset = () => Math.max(minDy, Math.min(maxDy, pointerY - startY + scrollY - startScroll));
    const targetIndex = (dy) => {
      const center = boxes[from].top + boxes[from].height / 2 + dy;
      let index = from;
      if (dy > 0) {
        for (let i = from + 1; i < rows.length; i += 1) {
          if (center > boxes[i].top + boxes[i].height / 2) index = i;
        }
      } else if (dy < 0) {
        for (let i = from - 1; i >= 0; i -= 1) {
          if (center < boxes[i].top + boxes[i].height / 2) index = i;
        }
      }
      return index;
    };
    const layout = () => {
      const dy = offset();
      to = targetIndex(dy);
      row.style.transform = `translateY(${dy}px)`;
      rows.forEach((other, position) => {
        if (other === row) return;
        const shift = position > from && position <= to ? -step : position < from && position >= to ? step : 0;
        other.style.transform = shift ? `translateY(${shift}px)` : "";
      });
    };
    const edge = () => {
      const top = rootLength("--topbar") + step;
      const bottom = innerHeight - rootLength("--navbar") - step;
      const speed = pointerY < top ? pointerY - top : pointerY > bottom ? pointerY - bottom : 0;
      if (speed) {
        scrollBy(0, speed / 4);
        layout();
      }
      frame = requestAnimationFrame(edge);
    };
    const move = (moveEvent) => {
      pointerY = moveEvent.clientY;
      if (!started) {
        if (Math.abs(pointerY - startY) < TOUCH_SLOP) return;
        started = true;
        list.classList.add("sorting");
        row.classList.add("dragging");
        frame = requestAnimationFrame(edge);
      }
      layout();
    };
    const end = (endEvent) => {
      const cancelled = endEvent.type === "pointercancel";
      dragged = started ? handle : null;
      cancelAnimationFrame(frame);
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", end);
      handle.removeEventListener("pointercancel", end);
      if (!started) return;
      const committed = !cancelled && to !== from;
      const visualTop = row.getBoundingClientRect().top;
      list.classList.add("settling");
      for (const other of rows) other.style.removeProperty("transform");
      if (committed) list.insertBefore(row, to > from ? rows[to].nextSibling : rows[to]);
      const delta = visualTop - row.getBoundingClientRect().top;
      if (delta) row.style.transform = `translateY(${delta}px)`;
      row.getBoundingClientRect();
      list.classList.remove("settling");
      row.classList.remove("dragging");
      row.style.removeProperty("transform");
      clearTimeout(sortTimer);
      sortTimer = setTimeout(() => {
        list.classList.remove("sorting");
        if (committed) onSort(keyed().map((node) => node.dataset.key));
        list.dispatchEvent(new Event("swipeend", { bubbles: true }));
      }, matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 360);
    };
    handle.setPointerCapture(event.pointerId);
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
  });
  return list;
}

export function emptyState(symbol, title, message, action) {
  return el("div", { class: "empty" }, [icon(symbol), el("strong", { text: title }), el("p", { text: message }), action]);
}

export function switchInput(checked, onChange) {
  let drag = null;
  let swallow = false;
  const finish = (commit) => {
    if (!drag) return;
    const { id, moved, offset } = drag;
    drag = null;
    if (input.hasPointerCapture(id)) input.releasePointerCapture(id);
    if (!moved) return;
    input.classList.remove("dragging");
    input.style.removeProperty("--switch-x");
    swallow = true;
    setTimeout(() => {
      swallow = false;
    }, 0);
    if (!commit) return;
    const next = offset >= 10;
    if (next === input.checked) return;
    input.checked = next;
    onChange(next);
  };
  const input = el("input", {
    type: "checkbox",
    class: "switch",
    role: "switch",
    name: "enabled",
    checked,
    onclick: (event) => {
      if (!swallow) return;
      swallow = false;
      event.preventDefault();
    },
    onchange: (event) => onChange(event.target.checked),
    onpointerdown: (event) => {
      if (event.button !== 0 || input.disabled) return;
      drag = { id: event.pointerId, startX: event.clientX, base: input.checked ? 20 : 0, offset: input.checked ? 20 : 0, moved: false };
    },
    onpointermove: (event) => {
      if (!drag || event.pointerId !== drag.id) return;
      const dx = event.clientX - drag.startX;
      if (!drag.moved) {
        if (Math.abs(dx) <= 4) return;
        drag.moved = true;
        input.setPointerCapture(drag.id);
        input.classList.add("dragging");
      }
      drag.offset = Math.min(20, Math.max(0, drag.base + dx));
      input.style.setProperty("--switch-x", `${drag.offset}px`);
    },
    onpointerup: (event) => {
      if (drag && event.pointerId === drag.id) finish(true);
    },
    onpointercancel: (event) => {
      if (drag && event.pointerId === drag.id) finish(false);
    }
  });
  return input;
}

const DISMISS_DISTANCE = 56;
const DISMISS_VELOCITY = 125;

export function swipeAction(content, symbol, onAction) {
  const wrap = el("div", { class: "swipe" }, [el("div", { class: "swipe-background" }, icon(symbol)), content]);
  let offset = 0;
  let start = null;
  let dragging = false;
  let dismissing = false;
  let swallow = false;
  let snapTimer = 0;
  let samples = [];
  const rest = () => {
    clearTimeout(snapTimer);
    snapTimer = 0;
    wrap.classList.remove("swiping");
    wrap.dispatchEvent(new Event("swipeend", { bubbles: true }));
  };
  const move = (x, animate) => {
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const from = offset;
    offset = x;
    clearTimeout(snapTimer);
    snapTimer = 0;
    content.style.transition = animate && !reduced ? "" : "none";
    content.style.transform = x ? `translateX(${x}px)` : "";
    wrap.classList.toggle("armed", x <= -DISMISS_DISTANCE);
    if (x !== 0 || (!animate && !reduced)) {
      wrap.classList.add("swiping");
    } else if (from === 0 || reduced) {
      rest();
    } else {
      snapTimer = setTimeout(() => {
        if (offset === 0 && !dismissing) rest();
      }, 500);
    }
  };
  const dismiss = async () => {
    if (dismissing) return;
    dismissing = true;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    move(-wrap.offsetWidth, !reduced);
    const collapse = [
      wrap.animate([{ height: `${wrap.offsetHeight}px` }, { height: "0px" }], reduced ? { duration: 0, fill: "forwards" } : { ...rootMotion("--md-default-spatial"), delay: 120, fill: "forwards" }),
      wrap.animate([{ opacity: 1 }, { opacity: 0 }], reduced ? { duration: 0, fill: "forwards" } : { ...rootMotion("--md-default-effects"), delay: 120, fill: "forwards" })
    ];
    await Promise.all(collapse.map((animation) => animation.finished));
    wrap.classList.remove("swiping");
    let ok = false;
    try {
      ok = (await onAction()) !== false;
    } catch {}
    if (ok) return;
    dismissing = false;
    for (const animation of collapse) animation.cancel();
    wrap.classList.add("swiping");
    move(0, true);
  };
  const onSettle = (event) => {
    if (event.target === content && offset === 0 && !dismissing) rest();
  };
  content.addEventListener("transitionend", onSettle);
  content.addEventListener("transitioncancel", onSettle);
  wrap.addEventListener("pointerdown", (event) => {
    if (event.pointerType === "mouse" || offset !== 0 || dismissing) return;
    start = { x: event.clientX, y: event.clientY, id: event.pointerId };
    dragging = false;
  });
  wrap.addEventListener("pointermove", (event) => {
    if (!start || event.pointerId !== start.id || dismissing) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (!dragging) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) start = null;
      if (!start || Math.abs(dx) < 10) return;
      dragging = true;
      samples = [];
      wrap.setPointerCapture(event.pointerId);
    }
    samples.push({ x: event.clientX, t: event.timeStamp });
    while (samples.length > 2 && event.timeStamp - samples[0].t > 100) samples.shift();
    move(Math.min(0, dx), false);
  });
  const release = (event) => {
    if (!start || event.pointerId !== start.id) return;
    start = null;
    if (!dragging) return;
    dragging = false;
    swallow = true;
    setTimeout(() => {
      swallow = false;
    }, 0);
    const first = samples[0];
    const last = samples[samples.length - 1];
    const speed = last && last.t > first.t ? ((last.x - first.x) / (last.t - first.t)) * 1000 : 0;
    samples = [];
    if (event.type === "pointerup" && (speed <= -DISMISS_VELOCITY || (speed < DISMISS_VELOCITY && offset <= -DISMISS_DISTANCE))) return dismiss();
    move(0, true);
  };
  wrap.addEventListener("pointerup", release);
  wrap.addEventListener("pointercancel", release);
  wrap.addEventListener(
    "click",
    (event) => {
      if (!swallow && offset === 0 && !dismissing) return;
      event.preventDefault();
      event.stopPropagation();
    },
    true
  );
  wrap.dismiss = dismiss;
  return wrap;
}

export const filterChip = (label, selected, onClick) => el("button", { class: selected ? "chip on" : "chip", type: "button", ariaPressed: String(selected), onclick: onClick }, [selected ? icon("check") : null, label]);

export function chipStrip(chips) {
  const strip = el("div", { class: "chips" }, chips);
  requestAnimationFrame(() => {
    const pressed = strip.querySelector(".chip.on");
    if (!pressed) return;
    const over = pressed.getBoundingClientRect().right - strip.getBoundingClientRect().right;
    if (over > 0) strip.scrollLeft += over + 32;
  });
  return strip;
}

export function pageHead(title, subtitle) {
  return el("header", { class: "page-head" }, [
    el("h1", { class: "page-title", text: title }),
    subtitle ? el("p", { class: "page-subtitle", text: subtitle }) : null
  ]);
}

export function setFab(spec) {
  const host = document.getElementById("fab-host");
  if (!spec) return host.replaceChildren();
  const { icon: symbol, label, onClick } = spec;
  host.replaceChildren(
    el(
      "button",
      {
        class: "fab",
        type: "button",
        ariaLabel: label,
        onclick: onClick
      },
      [icon(symbol), el("span", { class: "fab-label", ariaHidden: "true", text: label })]
    )
  );
}

let persistentBar = null;
let snackbarTimer = 0;
let snackbarRun = 0;
let snackbarActive = false;
let snackbarDismiss = null;
let snackbarDrop = null;

export function clearDeferredSnackbar() {
  if (!snackbarDismiss) return;
  snackbarDismiss = null;
  snackbarDrop?.();
}

function showBar(node) {
  const host = document.getElementById("snackbar-host");
  if (host.matches(":popover-open")) host.hidePopover();
  host.replaceChildren(node);
  host.showPopover();
}

function buildBar(message, action, onAction, extra = {}) {
  if (!action) return el("div", { class: "snackbar", text: message, ...extra });
  return el("div", { class: "snackbar", role: "alert", ...extra }, [el("span", { text: message }), el("button", { class: "btn text", type: "button", text: action, onclick: onAction })]);
}

function restorePersistent() {
  const host = document.getElementById("snackbar-host");
  if (persistentBar) return showBar(buildBar(persistentBar.message, persistentBar.action, persistentBar.onAction));
  if (!host.children.length && host.matches(":popover-open")) host.hidePopover();
}

export function persistentSnackbar(message, action, onAction) {
  const host = document.getElementById("snackbar-host");
  if (!message) {
    if (!persistentBar) return;
    persistentBar = null;
    if (!snackbarActive) {
      host.replaceChildren();
      if (host.matches(":popover-open")) host.hidePopover();
    }
    return;
  }
  const changed = !persistentBar || persistentBar.message !== message || persistentBar.action !== action;
  persistentBar = { message, action, onAction };
  if (!changed) return;
  if (!snackbarActive) showBar(buildBar(message, action, onAction));
  announce(message);
}

export function snackbar(message, action, onAction, onDismiss) {
  clearTimeout(snackbarTimer);
  snackbarTimer = 0;
  if (snackbarDismiss) {
    const flush = snackbarDismiss;
    snackbarDismiss = null;
    flush();
  }
  const run = ++snackbarRun;
  snackbarActive = true;
  snackbarDismiss = onDismiss || null;
  let remaining = action ? 6000 : 4000;
  let started = 0;
  let paused = false;
  let done = false;
  const drop = () => {
    if (run !== snackbarRun) return;
    clearTimeout(snackbarTimer);
    node.remove();
    snackbarTimer = 0;
    snackbarActive = false;
    snackbarDismiss = null;
    snackbarDrop = null;
    restorePersistent();
  };
  snackbarDrop = drop;
  const dismiss = (commit) => {
    if (done || run !== snackbarRun) return false;
    done = true;
    clearTimeout(snackbarTimer);
    snackbarTimer = 0;
    const flush = snackbarDismiss;
    snackbarDismiss = null;
    if (commit && flush) flush();
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      drop();
      return true;
    }
    node.classList.add("leaving");
    node.addEventListener("transitionend", drop, { once: true });
    setTimeout(drop, 600);
    return true;
  };
  const schedule = () => {
    if (paused || run !== snackbarRun) return;
    started = Date.now();
    snackbarTimer = setTimeout(() => dismiss(true), remaining);
  };
  const pause = () => {
    if (paused || !snackbarTimer) return;
    paused = true;
    clearTimeout(snackbarTimer);
    snackbarTimer = 0;
    remaining = Math.max(800, remaining - (Date.now() - started));
  };
  const resume = () => {
    if (!paused || node.classList.contains("leaving")) return;
    paused = false;
    schedule();
  };
  const node = buildBar(
    message,
    action,
    () => {
      if (dismiss(false)) onAction?.();
    },
    action ? { onpointerenter: pause, onpointerleave: resume, onfocusin: pause, onfocusout: resume } : {}
  );
  showBar(node);
  announce(message);
  schedule();
}

let lockedAt = null;

function lockPage(app) {
  if (lockedAt !== null) return;
  const box = app.getBoundingClientRect();
  lockedAt = scrollY;
  document.documentElement.classList.add("locked");
  Object.assign(app.style, { position: "fixed", top: `${box.top}px`, left: `${box.left}px`, width: `${box.width}px` });
}

function unlockPage(app) {
  if (lockedAt === null) return;
  const top = lockedAt;
  lockedAt = null;
  for (const property of ["position", "top", "left", "width"]) app.style.removeProperty(property);
  document.documentElement.classList.remove("locked");
  scrollTo({ top, behavior: "instant" });
}

const rootLength = (name) => parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name)) || 0;

const rootMotion = (name) => {
  const [duration, easing] = getComputedStyle(document.documentElement).getPropertyValue(name).trim().split(/ (.+)/s);
  return { duration: parseFloat(duration), easing };
};

export function closeDialogs() {
  const host = document.getElementById("dialog-host");
  const app = document.getElementById("app");
  if (openMenu && openMenu.matches(":popover-open")) openMenu.hidePopover();
  for (const trigger of document.querySelectorAll('[aria-expanded="true"]')) trigger.ariaExpanded = "false";
  for (const dialog of host.querySelectorAll("dialog")) {
    if (dialog.open) dialog.close();
    dialog.remove();
  }
  unlockPage(app);
}

function openDialog(build, onClose, role = null) {
  const host = document.getElementById("dialog-host");
  const keyboard = document.activeElement.matches(":focus-visible:not(input)");
  const app = document.getElementById("app");
  const dialog = el("dialog", { class: "dialog", tabIndex: -1, role, closedBy: "any" });
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    dialog.classList.add("closing");
    const finish = () => {
      if (!dialog.isConnected) return;
      if (dialog.open) dialog.close();
      dialog.remove();
      if (!document.querySelector("dialog[open]")) dispatchEvent(new Event("dialogclosed"));
    };
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      finish();
    } else {
      dialog.addEventListener("transitionend", (event) => {
        if (event.target === dialog && !event.pseudoElement) finish();
      });
      setTimeout(finish, 400);
    }
    if (!host.querySelector(".dialog:not(.closing)")) unlockPage(app);
    if (onClose) onClose();
  };
  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    close();
  });
  dialog.addEventListener("close", close);
  append(dialog, build(close));
  const heading = dialog.querySelector("h2");
  if (heading) {
    heading.id ||= uid();
    dialog.setAttribute("aria-labelledby", heading.id);
  }
  host.append(dialog);
  lockPage(app);
  dialog.showModal();
  (dialog.querySelector("input:not([type=radio])") || (keyboard && dialog.querySelector("input[type=radio]:checked, button:not(:disabled), [href]")) || dialog).focus();
}

const dialogActions = (buttons) => el("div", { class: "dialog-actions" }, buttons);

const textButton = (label, props = {}) => el("button", { class: "btn text", type: "button", text: label, ...props });

export function promptDialog(title, value, { label, action, invalid, input: props } = {}) {
  return new Promise((resolve) => {
    let answer = null;
    openDialog(
      (close) => {
        const done = textButton(action, { type: "submit" });
        const input = el("input", { type: "text", name: "value", autocomplete: "off", value: value || "", placeholder: " ", enterKeyHint: "done", ...props });
        const initial = (value || "").trim();
        const check = () => {
          const next = input.value.trim();
          done.disabled = next === initial || !next || Boolean(invalid && invalid(next));
        };
        input.addEventListener("input", check);
        check();
        return el(
          "form",
          {
            onsubmit: (event) => {
              event.preventDefault();
              if (done.disabled) return;
              answer = input.value.trim();
              close();
            }
          },
          [el("h2", { text: title }), el("label", { class: "field" }, [input, el("span", { text: label })]), dialogActions([textButton(t("cancel"), { onclick: close }), done])]
        );
      },
      () => resolve(answer)
    );
  });
}

export function confirmDialog(title, message, action) {
  return new Promise((resolve) => {
    let answer = false;
    openDialog(
      (close) => [
        el("h2", { text: title }),
        el("p", { text: message }),
        dialogActions([
          textButton(t("cancel"), { onclick: close }),
          textButton(action, {
            onclick: () => {
              answer = true;
              close();
            }
          })
        ])
      ],
      () => resolve(answer),
      "alertdialog"
    );
  });
}

export function chooseDialog(title, options, current, onSelect) {
  const heading = el("h2", { id: uid(), text: title });
  openDialog((close) => [
    heading,
    el(
      "div",
      { class: "choices", role: "radiogroup", "aria-labelledby": heading.id },
      options.map((option) =>
        el("label", { class: "choice" }, [
          el("input", { type: "radio", class: "radio", name: "choice", checked: option.value === current, onchange: () => onSelect(option.value) }),
          el("span", { text: option.label })
        ])
      )
    ),
    dialogActions([textButton(t("ok"), { onclick: close })])
  ]);
}

function menuItem(item, close) {
  return el("button", { class: "menu-item", type: "button", role: "menuitem", disabled: item.disabled, onclick: () => close(item.onSelect) }, [item.icon ? icon(item.icon) : null, el("span", { class: "menu-label", text: item.label })]);
}

let openMenu = null;

function popMenu(anchor, sections) {
  if (openMenu && openMenu.matches(":popover-open")) openMenu.hidePopover();
  const keyboard = anchor.matches(":focus-visible");
  let pending = null;
  const close = (after) => {
    pending = after || null;
    if (menu.matches(":popover-open")) menu.hidePopover();
  };
  const menu = el(
    "div",
    {
      class: "menu",
      popover: "auto",
      role: "menu",
      tabIndex: -1,
      ariaLabel: anchor.ariaLabel || anchor.textContent,
      ontoggle: (event) => {
        if (event.newState !== "closed") return;
        anchor.ariaExpanded = "false";
        if (openMenu === menu) openMenu = null;
        menu.remove();
        if (pending) {
          const run = pending;
          pending = null;
          run();
        }
      },
      onkeydown: (event) => {
        if (event.key === "Tab") {
          event.preventDefault();
          return close();
        }
        const items = [...menu.querySelectorAll(".menu-item:not(:disabled)")];
        const index = items.indexOf(document.activeElement);
        const next = { ArrowDown: index + 1, ArrowRight: index + 1, ArrowUp: index - 1, ArrowLeft: index - 1, Home: 0, End: items.length - 1 }[event.key];
        if (next === undefined || !items.length) return;
        event.preventDefault();
        items[index < 0 ? 0 : (next + items.length) % items.length].focus();
      }
    },
    sections.map((items) => el("div", { class: "menu-section", role: "none" }, items.map((item) => menuItem(item, close))))
  );
  openMenu = menu;
  document.body.append(menu);
  anchor.ariaExpanded = "true";
  menu.showPopover({ source: anchor });
  ((keyboard && menu.querySelector(".menu-item:not(:disabled)")) || menu).focus();
}
