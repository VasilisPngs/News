import { el, iconButton, swipeAction, snackbar } from "../dom.js";
import { t, ago } from "../i18n.js";
import { markOpened, articleAction, deferLess } from "../store.js";

const PICTURE_LIMIT = 300;
const pictures = new Map();
const broken = new Set();

export const clearBrokenPictures = () => broken.clear();

function markBroken(src) {
  if (navigator.onLine === false) return;
  if (broken.size >= PICTURE_LIMIT) broken.delete(broken.values().next().value);
  broken.add(src);
}

function keep(key, node) {
  pictures.delete(key);
  pictures.set(key, node);
  if (pictures.size > PICTURE_LIMIT) pictures.delete(pictures.keys().next().value);
}

function picture(key, src, props, onFail) {
  if (broken.has(src)) return null;
  const kept = pictures.get(key);
  if (kept && kept.getAttribute("src") === src) {
    keep(key, kept);
    return kept;
  }
  const node = el("img", {
    src,
    alt: "",
    decoding: "async",
    referrerPolicy: "no-referrer",
    ...props,
    onload: () => keep(key, node),
    onerror: () => {
      pictures.delete(key);
      markBroken(src);
      node.remove();
      if (onFail) onFail();
    }
  });
  return node;
}

function sourceIcon(article) {
  if (!article.icon || broken.has(article.icon)) return null;
  const node = el("img", {
    src: article.icon,
    alt: "",
    decoding: "async",
    referrerPolicy: "no-referrer",
    class: "source-icon",
    width: 16,
    height: 16,
    onerror: () => {
      markBroken(article.icon);
      node.remove();
    }
  });
  return node;
}

function source(article) {
  if (!article.source) return null;
  return el("span", { class: "supporting article-source" }, [sourceIcon(article), el("span", { text: article.source })]);
}

function meta(article) {
  return el("span", { class: "supporting article-meta", text: ago(article.published) });
}

async function act(article, action, mode) {
  if (action === "less") {
    const pending = deferLess(article);
    snackbar(t("lessDone"), t("undo"), () => pending.undo(), () => pending.commit());
    return true;
  }
  try {
    await articleAction(article, action);
    if (action === "unsave" && mode === "saved") {
      snackbar(t("unsaved"), t("undo"), () => articleAction(article, "save").catch(() => snackbar(t("actionFailed"))));
    }
    return true;
  } catch {
    snackbar(t("actionFailed"));
    return false;
  }
}

function thumbnail(article, row, index) {
  if (!article.image || broken.has(article.image)) return null;
  row.classList.add("with-image");
  const props = { class: "article-image", width: 96, height: 96 };
  if (index === 0) props.fetchPriority = "high";
  else if (index >= 3) props.loading = "lazy";
  return picture(`image:${article.id}`, article.image, props, () => row.classList.remove("with-image"));
}

function articleRow(article, mode, index) {
  const content = el("div", { class: article.opened ? "list-item article read" : "list-item article", "data-id": article.id });
  let saving = false;
  content.append(
    el("a", { class: "article-link grow", href: article.url, target: "_blank", rel: "noopener noreferrer", onclick: () => markOpened(article) }, [
      source(article),
      el("span", { class: "article-title", text: article.title }),
      meta(article),
      thumbnail(article, content, index)
    ]),
    el("div", { class: "article-actions" }, [
      mode === "foryou" ? iconButton("thumbDown", t("lessLikeThis"), (event) => event.currentTarget.closest(".swipe").dismiss()) : null,
      iconButton(
        article.saved ? "bookmarkFilled" : "bookmark",
        t("save"),
        async (event) => {
          if (mode === "saved") return event.currentTarget.closest(".swipe").dismiss();
          if (saving) return;
          saving = true;
          try {
            await act(article, article.saved ? "unsave" : "save", mode);
          } finally {
            saving = false;
          }
        },
        { class: article.saved ? "icon-btn selected" : "icon-btn", ariaPressed: String(Boolean(article.saved)) }
      )
    ])
  );
  if (mode === "foryou") return swipeAction(content, "thumbDown", () => act(article, "less", mode));
  if (mode === "saved") return swipeAction(content, "bookmarkRemove", () => act(article, "unsave", mode));
  return content;
}

export const articleList = (items, mode, offset = 0) => el("div", { class: "list" }, items.map((article, index) => articleRow(article, mode, offset + index)));
