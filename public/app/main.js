import { setFab, startTooltips, startArrowKeys, keepFocus, closeDialogs, persistentSnackbar, clearDeferredSnackbar } from "./dom.js";
import { startShell, scrollViewTop, watchBars } from "./shell.js";
import { appState, storeEvents, status, loadState, loadFeed, startDwell, finishDwell, pullRefresh, flushPendingLess } from "./store.js";
import { currentRoute, navigation, startRouter } from "./router.js";
import { renderForYou, stopForYou } from "./views/foryou.js";
import { renderSources, stopSources } from "./views/sources.js";
import { renderSaved, stopSaved } from "./views/saved.js";
import { renderSettings, renderTopics, renderTopic, renderSourceList } from "./views/settings.js";
import { clearBrokenPictures } from "./views/articles.js";
import { t } from "./i18n.js";
import { applyTheme } from "./theme.js";
import { loadPush } from "./push.js";
import { readLocal } from "./storage.js";
import { setPull } from "./pull.js";

const app = document.getElementById("app");
const view = document.getElementById("view");
const barLead = document.getElementById("bar-lead");
const barActions = document.getElementById("bar-actions");
const tabs = [...document.querySelectorAll(".nav-item")];

const VIEWS = {
  foryou: renderForYou,
  sources: renderSources,
  saved: renderSaved,
  settings: renderSettings,
  topics: renderTopics,
  topic: renderTopic,
  sourceList: renderSourceList
};

const DEPTH = { topics: 1, sourceList: 1, topic: 2 };

const TAB_LABELS = { foryou: "tabForYou", sources: "tabSources", saved: "tabSaved", settings: "tabSettings" };

const REFRESH_MS = 60000;

let lastRouteKey = "";
let lastTab = "";
let deferredRender = false;
let pressing = false;
let activeTransition = null;
const positions = new Map();

function isEditing() {
  const active = document.activeElement;
  if (view.querySelector(".swiping, .sorting")) return true;
  return Boolean(active) && view.contains(active) && active.tagName === "INPUT";
}

function render(force = false) {
  const route = currentRoute();
  const key = route.params.id ? `${route.name}:${route.params.id}` : route.name;
  if (!force && (isEditing() || pressing)) {
    deferredRender = true;
    if (key !== lastRouteKey && isEditing()) document.activeElement.blur();
    if (key === lastRouteKey) return;
  }
  if (key !== lastRouteKey && isEditing()) document.activeElement.blur();
  deferredRender = false;
  const { restore, animate } = navigation();
  for (const tab of tabs) {
    const current = tab.getAttribute("href") === route.tab;
    tab.classList.toggle("current", current);
    tab.ariaSelected = String(current);
    tab.tabIndex = current ? 0 : -1;
    const label = tab.querySelector(".nav-label");
    if (label) label.textContent = t(TAB_LABELS[tab.dataset.route]);
  }
  const changed = key !== lastRouteKey;
  const from = DEPTH[lastRouteKey.split(":")[0]] || 0;
  const to = DEPTH[route.name] || 0;
  const lateral = from !== to ? (to > from ? "push" : "pop") : null;
  const direction = animate && changed && lastTab ? (route.tab === lastTab ? lateral : "tab") : null;
  if (changed) {
    stopForYou();
    stopSources();
    stopSaved();
    closeDialogs();
    positions.set(lastRouteKey, scrollY);
  }
  if (activeTransition) {
    activeTransition.skipTransition();
    activeTransition = null;
  }
  const draw = () => {
    view.replaceChildren();
    barLead.replaceChildren();
    barActions.replaceChildren();
    setFab(null);
    delete view.dataset.title;
    VIEWS[route.name](view, route.params);
  };
  const update = () => {
    if (changed) draw();
    else keepFocus(app, draw);
    const pullable = (route.name === "foryou" && appState().topics.length > 0) || (route.name === "sources" && appState().sources.length > 0);
    setPull(pullable ? route.name : null, () => {
      clearBrokenPictures();
      if (route.name === "foryou") clearDeferredSnackbar();
      return pullRefresh(route.name, readLocal("news.source"));
    });
    if (changed) {
      lastRouteKey = key;
      lastTab = route.tab;
      if (restore && positions.has(key)) scrollTo({ top: positions.get(key), behavior: "instant" });
      else scrollViewTop();
    }
    watchBars();
  };
  if (direction && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
    const transition = document.startViewTransition({ update, types: [direction] });
    activeTransition = transition;
    transition.ready.catch(() => {});
    transition.finished.catch(() => {}).finally(() => {
      if (activeTransition === transition) activeTransition = null;
    });
  } else {
    update();
  }
}

function paintAuth() {
  if (status().auth) persistentSnackbar(t("sessionExpired"), t("statusSignIn"), () => (location.href = "/api/signin"));
  else persistentSnackbar(null);
}

const UPDATE_CHECK_MS = 60000;

function swScriptUrl() {
  return trustedTypes
    .createPolicy("sw", {
      createScriptURL: (url) => {
        if (url !== "/sw.js") throw new TypeError(url);
        return url;
      }
    })
    .createScriptURL("/sw.js");
}

function watchServiceWorker() {
  let replacing = Boolean(navigator.serviceWorker.controller);
  let updated = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (replacing) updated = true;
    else replacing = true;
  });
  navigator.serviceWorker.ready.then((registration) => {
    let checkedAt = Date.now();
    addEventListener("visibilitychange", () => {
      if (document.visibilityState !== "visible") return;
      if (updated && !isEditing() && !document.querySelector("dialog[open]")) return location.reload();
      if (Date.now() - checkedAt < UPDATE_CHECK_MS) return;
      checkedAt = Date.now();
      registration.update().catch(() => {});
    });
  });
  navigator.serviceWorker.register(swScriptUrl());
}

let refreshedAt = 0;

function refreshVisible() {
  if (document.visibilityState !== "visible" || Date.now() - refreshedAt < REFRESH_MS) return;
  refreshedAt = Date.now();
  loadState().catch(() => {});
  const route = currentRoute().name;
  if (route === "foryou") loadFeed("foryou", null, true).catch(() => {});
  if (route === "sources") loadFeed("sources", readLocal("news.source"), true).catch(() => {});
  if (route === "saved") loadFeed("saved", null, true).catch(() => {});
}

function renderDeferred() {
  setTimeout(() => {
    if (deferredRender && !pressing && !isEditing()) render();
  }, 0);
}

function release() {
  setTimeout(() => {
    pressing = false;
    renderDeferred();
  }, 0);
}

const RETURN_GRACE_MS = 1000;

document.addEventListener(
  "pointerdown",
  (event) => {
    if (event.button === 0) pressing = true;
    finishDwell(RETURN_GRACE_MS);
  },
  true
);
document.addEventListener("pointerup", release, true);
document.addEventListener("pointercancel", release, true);
document.addEventListener("contextmenu", release, true);
addEventListener("blur", () => {
  startDwell();
  release();
});
view.addEventListener("focusout", renderDeferred);
view.addEventListener("swipeend", renderDeferred);

const TAB_KEYS = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

document.querySelector(".navbar").addEventListener("keydown", (event) => {
  const index = tabs.indexOf(event.target);
  if (index < 0) return;
  if (event.key === " ") {
    event.preventDefault();
    return event.target.click();
  }
  const next = event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : TAB_KEYS[event.key] ? (index + TAB_KEYS[event.key] + tabs.length) % tabs.length : -1;
  if (next < 0) return;
  event.preventDefault();
  tabs[next].focus();
});

function boot() {
  startShell();
  startTooltips();
  startArrowKeys();
  applyTheme();
  storeEvents.addEventListener("changed", () => {
    paintAuth();
    render();
  });
  startRouter(() => render(true));
  refreshedAt = Date.now();
  loadState().catch(() => {});
  loadPush().then(() => render());
  addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      startDwell();
      flushPendingLess(true);
      clearDeferredSnackbar();
    } else {
      finishDwell();
    }
    refreshVisible();
  });
  addEventListener("pagehide", () => flushPendingLess(true));
  addEventListener("online", () => {
    clearBrokenPictures();
    refreshedAt = 0;
    refreshVisible();
  });
  finishDwell();
  watchServiceWorker();
}

boot();
