import { el, icon, iconButton, emptyState, promptDialog, snackbar, loading, pageHead, setFab } from "../dom.js";
import { t, CATEGORIES } from "../i18n.js";
import { appState, feed, loadFeed, addTopic, markSeen, feedFailed } from "../store.js";
import { articleList } from "./articles.js";
import { refreshNow } from "../pull.js";

const barActions = document.getElementById("bar-actions");
const SEEN_MS = 1000;
const SEEN_GAP_MS = 30 * 60000;
const FLUSH_MS = 3000;
const reported = new Map();
const pending = new Set();
const timers = new Map();
let observer = null;
let flushTimer = 0;

function flush() {
  clearTimeout(flushTimer);
  if (pending.size) markSeen([...pending]);
  pending.clear();
}

function seen(id) {
  timers.delete(id);
  if (Date.now() - (reported.get(id) || 0) < SEEN_GAP_MS) return;
  reported.set(id, Date.now());
  pending.add(id);
  clearTimeout(flushTimer);
  flushTimer = setTimeout(flush, FLUSH_MS);
}

export function stopForYou() {
  observer?.disconnect();
  observer = null;
  timers.forEach(clearTimeout);
  timers.clear();
  flush();
}

function watchSeen(root) {
  observer?.disconnect();
  timers.forEach(clearTimeout);
  timers.clear();
  observer = new IntersectionObserver(
    (entries) => {
      for (const { target, isIntersecting } of entries) {
        const id = target.dataset.id;
        if (isIntersecting) timers.getOrInsertComputed(id, () => setTimeout(() => seen(id), SEEN_MS));
        if (!isIntersecting) {
          clearTimeout(timers.get(id));
          timers.delete(id);
        }
      }
    },
    { threshold: 0.6 }
  );
  for (const node of root.querySelectorAll("[data-id]")) observer.observe(node);
}

addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") flush();
});

async function newTopic() {
  const taken = (next) => appState().topics.some((topic) => topic.name.toLocaleLowerCase() === next.toLocaleLowerCase());
  const name = await promptDialog(t("newTopic"), "", { label: t("topicLabel"), action: t("add"), invalid: taken });
  if (!name) return;
  try {
    await addTopic(name);
  } catch (error) {
    snackbar(error.code === "duplicate" ? t("topicExists") : t("actionFailed"));
  }
}

function categoryButtons() {
  return el(
    "div",
    { class: "chips wrap" },
    CATEGORIES.map((name) =>
      el(
        "button",
        {
          class: "btn outlined xs",
          type: "button",
          onclick: async (event) => {
            const button = event.currentTarget;
            button.disabled = true;
            try {
              await addTopic(name);
            } catch {
              button.disabled = false;
              snackbar(t("actionFailed"));
            }
          }
        },
        [icon("add"), name]
      )
    )
  );
}

function page(state) {
  state.classList.add("page");
  return state;
}

export function renderForYou(container) {
  container.dataset.title = "News";
  container.append(pageHead("News"));
  if (appState().topics.length === 0) {
    stopForYou();
    container.append(
      emptyState("sparkles", t("noTopics"), t("noTopicsHint"), el("button", { class: "btn", type: "button", text: t("newTopic"), onclick: newTopic })),
      el("section", { class: "group" }, [el("h2", { text: t("categories") }), categoryButtons()])
    );
    return;
  }
  barActions.append(iconButton("refresh", t("refresh"), refreshNow));
  setFab({ icon: "add", label: t("newTopic"), onClick: newTopic });
  loadFeed("foryou").catch(() => {});
  const current = feed("foryou");
  if (!current && !feedFailed("foryou")) {
    stopForYou();
    container.append(loading());
    return;
  }
  if (!current || current.items.length === 0) {
    stopForYou();
    container.append(page(emptyState("sparkles", t("searching"), t("searchingHint"))));
    return;
  }
  const list = el("section", { class: "group" }, articleList(current.items, "foryou"));
  container.append(list);
  watchSeen(list);
}
