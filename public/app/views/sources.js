import { el, icon, iconButton, emptyState, promptDialog, snackbar, chipStrip, filterChip, loading, pageHead, setFab } from "../dom.js";
import { t, dayLabel, dayStart } from "../i18n.js";
import { appState, feed, loadFeed, loadMore, addSource, feedFailed } from "../store.js";
import { readLocal, writeLocal } from "../storage.js";
import { navigate } from "../router.js";
import { articleList } from "./articles.js";
import { refreshNow } from "../pull.js";

const barActions = document.getElementById("bar-actions");
const SOURCE_KEY = "news.source";
const SEARCH_DELAY_MS = 350;
let observer = null;
let searchOpen = false;
let searchQuery = "";
let searchTimer = 0;

export function stopSources() {
  observer?.disconnect();
  observer = null;
  clearTimeout(searchTimer);
  searchTimer = 0;
  searchOpen = false;
  searchQuery = "";
}

async function newSource() {
  const url = await promptDialog(t("newSource"), "", { label: t("sourceLabel"), action: t("add"), input: { inputMode: "url", autocapitalize: "none", spellcheck: false, autocorrect: false } });
  if (!url) return;
  snackbar(t("sourceSearching"));
  try {
    const added = await addSource(url);
    if (added) snackbar(t("sourceAdded"));
  } catch (error) {
    snackbar(error.code === "no_feed" ? t("noFeed") : t("actionFailed"));
  }
}

function sourceChips(sources, active) {
  const chip = (id, label) =>
    filterChip(label, id === active, () => {
      writeLocal(SOURCE_KEY, id);
      navigate("/following");
    });
  return chipStrip([chip(null, t("all")), ...sources.map((source) => chip(source.id, source.title))]);
}

function page(state) {
  state.classList.add("page");
  return state;
}

export function renderSources(container) {
  const { sources } = appState();
  const stored = readLocal(SOURCE_KEY);
  const active = sources.some((source) => source.id === stored) ? stored : null;
  container.dataset.title = t("sourcesTitle");
  container.append(pageHead(t("sourcesTitle")));
  if (sources.length === 0) {
    stopSources();
    container.append(page(emptyState("news", t("noSources"), t("noSourcesHint"), el("button", { class: "btn", type: "button", text: t("newSource"), onclick: newSource }))));
    return;
  }
  const toggleSearch = () => {
    searchOpen = !searchOpen;
    if (!searchOpen) {
      clearTimeout(searchTimer);
      searchQuery = "";
    }
    navigate("/following");
    if (searchOpen) container.querySelector(".search-bar input")?.focus();
  };
  barActions.append(
    iconButton(searchOpen ? "close" : "search", t(searchOpen ? "close" : "search"), toggleSearch),
    iconButton("refresh", t("refresh"), refreshNow)
  );
  setFab({ icon: "add", label: t("newSource"), onClick: newSource });
  const results = el("div", { class: "feed-groups" });
  const paintResults = (q) => {
    observer?.disconnect();
    observer = null;
    const current = feed("sources", active, q);
    if (!current && !feedFailed("sources", active, q)) {
      results.replaceChildren(loading());
      return;
    }
    if (!current || current.items.length === 0) {
      results.replaceChildren(page(q ? emptyState("search", t("noSearchResults"), t("noSearchResultsHint")) : emptyState("news", t("noArticles"), t("noArticlesHint"))));
      return;
    }
    const nodes = [];
    let offset = 0;
    for (const [day, items] of Map.groupBy(current.items, (item) => dayStart(item.published))) {
      nodes.push(el("section", { class: "group" }, [el("h2", { text: dayLabel(day) }), articleList(items, "sources", offset)]));
      offset += items.length;
    }
    if (current.more !== false) {
      const more = loading();
      more.classList.add("more");
      nodes.push(more);
      observer = new IntersectionObserver(
        (entries) => {
          if (!entries.some((entry) => entry.isIntersecting)) return;
          const req = loadMore("sources", active, q);
          if (req) req.then(() => results.isConnected && searchQuery === q && paintResults(q));
        },
        { rootMargin: "0px 0px 100% 0px" }
      );
      observer.observe(more);
    }
    results.replaceChildren(...nodes);
  };
  const runSearch = (force = false) => {
    const q = searchQuery;
    paintResults(q);
    loadFeed("sources", active, force, q, Boolean(q))
      .then(() => {
        if (results.isConnected && searchQuery === q) paintResults(q);
      })
      .catch(() => {
        if (results.isConnected && searchQuery === q) paintResults(q);
      });
  };
  const barNodes = [];
  if (searchOpen) {
    const input = el("input", {
      type: "search",
      name: "q",
      value: searchQuery,
      placeholder: t("searchPlaceholder"),
      ariaLabel: t("search"),
      autocomplete: "off",
      enterKeyHint: "search",
      oninput: () => {
        searchQuery = input.value.trim();
        searchBar.classList.toggle("filled", Boolean(input.value));
        clearTimeout(searchTimer);
        searchTimer = setTimeout(() => {
          searchTimer = 0;
          runSearch(Boolean(searchQuery));
        }, searchQuery ? SEARCH_DELAY_MS : 0);
      },
      onkeydown: (event) => {
        if (event.key === "Enter") {
          if (searchTimer) {
            clearTimeout(searchTimer);
            searchTimer = 0;
            runSearch(Boolean(searchQuery));
          }
          input.blur();
          return;
        }
        if (event.key !== "Escape") return;
        event.preventDefault();
        if (input.value) {
          input.value = "";
          searchQuery = "";
          searchBar.classList.remove("filled");
          clearTimeout(searchTimer);
          searchTimer = 0;
          runSearch(false);
        } else {
          toggleSearch();
          barActions.querySelector("button")?.focus();
        }
      }
    });
    const clear = iconButton(
      "close",
      t("clearSearch"),
      () => {
        input.value = "";
        searchQuery = "";
        searchBar.classList.remove("filled");
        clearTimeout(searchTimer);
        searchTimer = 0;
        runSearch(false);
        if (document.activeElement === clear) input.focus();
      },
      { onpointerdown: (event) => event.preventDefault() }
    );
    const searchBar = el("label", { class: searchQuery ? "search-bar filled" : "search-bar" }, [icon("search"), input, clear]);
    barNodes.push(searchBar);
  }
  if (sources.length > 1) barNodes.push(sourceChips(sources, active));
  if (barNodes.length) container.append(el(searchOpen ? "search" : "div", { class: "list-bar" }, barNodes));
  container.append(results);
  runSearch(false);
}
