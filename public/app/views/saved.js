import { el, icon, iconButton, emptyState, loading, pageHead } from "../dom.js";
import { t } from "../i18n.js";
import { feed, loadFeed, feedFailed } from "../store.js";
import { navigate } from "../router.js";
import { articleList } from "./articles.js";

const barActions = document.getElementById("bar-actions");
let searchOpen = false;
let searchQuery = "";

const fold = (text) => String(text || "").toLocaleLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/ς/g, "σ");

export function stopSaved() {
  searchOpen = false;
  searchQuery = "";
}

function page(state) {
  state.classList.add("page");
  return state;
}

export function renderSaved(container) {
  container.dataset.title = t("savedTitle");
  container.append(pageHead(t("savedTitle")));
  loadFeed("saved").catch(() => {});
  const current = feed("saved");
  if (!current && !feedFailed("saved")) {
    container.append(loading());
    return;
  }
  if (!current || current.items.length === 0) {
    stopSaved();
    container.append(page(emptyState("bookmark", t("noSaved"), t("noSavedHint"))));
    return;
  }
  const toggleSearch = () => {
    searchOpen = !searchOpen;
    if (!searchOpen) searchQuery = "";
    navigate("/saved");
    if (searchOpen) container.querySelector(".search-bar input")?.focus();
  };
  barActions.append(iconButton(searchOpen ? "close" : "search", t(searchOpen ? "close" : "search"), toggleSearch));
  const results = el("div", { class: "feed-groups" });
  const paintResults = () => {
    const terms = fold(searchQuery).split(/\s+/).filter(Boolean);
    const items = terms.length ? current.items.filter((item) => {
      const text = `${fold(item.title)} ${fold(item.source)}`;
      return terms.every((term) => text.includes(term));
    }) : current.items;
    if (items.length === 0) {
      results.replaceChildren(page(emptyState("search", t("noSearchResults"), t("noSearchResultsHint"))));
      return;
    }
    results.replaceChildren(el("section", { class: "group" }, articleList(items, "saved")));
  };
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
        paintResults();
      },
      onkeydown: (event) => {
        if (event.key === "Enter") {
          input.blur();
          return;
        }
        if (event.key !== "Escape") return;
        event.preventDefault();
        if (input.value) {
          input.value = "";
          searchQuery = "";
          searchBar.classList.remove("filled");
          paintResults();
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
        paintResults();
        if (document.activeElement === clear) input.focus();
      },
      { onpointerdown: (event) => event.preventDefault() }
    );
    const searchBar = el("label", { class: searchQuery ? "search-bar filled" : "search-bar" }, [icon("search"), input, clear]);
    container.append(el("search", { class: "list-bar" }, searchBar));
  }
  container.append(results);
  paintResults();
}
