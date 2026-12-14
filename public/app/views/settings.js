import { el, icon, iconButton, snackbar, confirmDialog, chooseDialog, promptDialog, switchInput, sortable, emptyState } from "../dom.js";
import { t, formatter } from "../i18n.js";
import { goBack } from "../router.js";
import { themeMode, themeModes, setTheme } from "../theme.js";
import { pushSupported, pushEnabled, enablePush, disablePush } from "../push.js";
import { appState, addTopic, renameTopic, deleteTopic, addSource, renameSource, deleteSource, muteSource, orderSources } from "../store.js";
import { writeLocal } from "../storage.js";

const barLead = document.getElementById("bar-lead");
const barActions = document.getElementById("bar-actions");

const section = (title, content) => el("section", { class: "group" }, [title ? el("h2", { text: title }) : null, content]);

const lines = (label, detail) => el("span", { class: "grow" }, [el("div", { text: label }), detail ? el("div", { class: "supporting", text: detail }) : null]);

const host = (site) => {
  try {
    return new URL(site).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
};

function link(href, label, detail) {
  return el("a", { class: "list-item action", href, "data-link": "" }, [el("span", { class: "grow", text: label }), detail ? el("span", { class: "trailing", text: detail }) : null]);
}

function addRow(label, onClick) {
  return el("button", { class: "list-item action", type: "button", onclick: onClick }, [icon("add"), el("span", { class: "grow", text: label })]);
}

function choice(label, options, current, onPick) {
  const value = el("div", { class: "supporting", text: options.find((option) => option.value === current)?.label || "" });
  return el(
    "button",
    {
      class: "list-item action",
      type: "button",
      onclick: async () => {
        const next = await chooseDialog(label, options, current);
        if (!next || next === current) return;
        current = next;
        value.textContent = options.find((option) => option.value === next).label;
        onPick(next);
      }
    },
    el("span", { class: "grow" }, [el("div", { text: label }), value])
  );
}

export function renderSettings(container) {
  const { topics, sources } = appState();
  const count = (value) => (value ? formatter(Intl.NumberFormat).format(value) : "");
  container.dataset.title = t("settingsTitle");
  container.append(section(t("content"), el("div", { class: "list" }, [link("/settings/topics", t("topics"), count(topics.length)), link("/settings/following", t("sources"), count(sources.length))])));

  if (pushSupported) {
    const alerts = switchInput(pushEnabled(), async (next) => {
      try {
        if (next) await enablePush();
        else await disablePush();
      } catch {
        snackbar(Notification.permission === "denied" ? t("notificationsBlocked") : t("notificationsFailed"));
      }
      alerts.checked = pushEnabled();
    });
    container.append(section(t("notifications"), el("div", { class: "list" }, el("label", { class: "list-item" }, [lines(t("importantNews"), t("importantNewsNote")), alerts]))));
  }

  const themes = themeModes().map((mode) => ({ value: mode, label: t(`theme${mode[0].toUpperCase()}${mode.slice(1)}`) }));
  container.append(section(t("preferences"), el("div", { class: "list" }, [choice(t("theme"), themes, themeMode(), setTheme)])));
}

function manageList(container, title, rows, empty) {
  barLead.append(iconButton("back", t("back"), () => goBack("/settings")));
  container.dataset.title = title;
  if (rows.children.length) return container.append(section(null, rows));
  empty.classList.add("page");
  container.append(empty);
}

function manageRow(id, label, detail, { href, onRename, onDelete, draggable }) {
  const body = href
    ? el("a", { class: "grow", href, "data-link": "" }, [el("div", { text: label }), detail ? el("div", { class: "supporting", text: detail }) : null])
    : el("button", { class: "grow", type: "button", onclick: onRename }, [el("div", { text: label }), detail ? el("div", { class: "supporting", text: detail }) : null]);
  return el("div", { class: "list-item manage", "data-key": id }, [
    draggable ? el("button", { class: "drag-handle", type: "button", ariaLabel: t("moveNamed", { name: label }), ariaHasPopup: "menu", ariaExpanded: "false" }, icon("grip")) : null,
    body,
    iconButton("trash", t("deleteNamed", { name: label }), onDelete)
  ]);
}

async function attempt(work) {
  try {
    await work();
    return true;
  } catch {
    snackbar(t("actionFailed"));
    return false;
  }
}

export function renderTopics(container) {
  const { topics, discovered = [] } = appState();
  const taken = (name, except = null) => topics.some((topic) => topic.id !== except && topic.name.toLocaleLowerCase() === name.trim().toLocaleLowerCase());
  const createTopic = async () => {
    const name = await promptDialog(t("newTopic"), "", { label: t("topicLabel"), action: t("add"), cancel: t("cancel"), required: true, invalid: (next) => taken(next) });
    if (!name) return;
    try {
      await addTopic(name);
    } catch (error) {
      snackbar(error.code === "duplicate" ? t("topicExists") : t("actionFailed"));
    }
  };
  const summary = (id) => {
    const found = discovered.filter((source) => source.topic === id);
    const active = found.filter((source) => !source.muted).length;
    if (active === 1) return t("aiSourcesOne");
    if (active > 1) return t("aiSourcesOther", { n: formatter(Intl.NumberFormat).format(active) });
    return found.length ? t("aiSourcesMuted") : t("aiSourcesFinding");
  };
  const rows = el(
    "div",
    { class: "list" },
    topics.map((topic) =>
      manageRow(topic.id, topic.name, summary(topic.id), {
        href: `/settings/topics/${topic.id}`,
        onDelete: async () => {
          if (await confirmDialog(t("deleteTopic"), t("deleteTopicBody"), t("delete"), t("cancel"))) attempt(() => deleteTopic(topic.id));
        }
      })
    )
  );
  if (topics.length) rows.append(addRow(t("newTopic"), createTopic));
  manageList(container, t("topics"), rows, emptyState("sparkles", t("noTopics"), t("topicsEmptyHint"), el("button", { class: "btn", type: "button", text: t("newTopic"), onclick: createTopic })));
}

export function renderTopic(container, params) {
  const { topics, discovered = [] } = appState();
  const topic = topics.find((item) => item.id === params.id);
  barLead.append(iconButton("back", t("back"), () => goBack("/settings/topics")));
  if (!topic) {
    container.dataset.title = t("topics");
    const empty = emptyState("sparkles", t("topicNotFound"), t("topicsEmptyHint"));
    empty.classList.add("page");
    container.append(empty);
    return;
  }
  const taken = (name) => topics.some((item) => item.id !== topic.id && item.name.toLocaleLowerCase() === name.trim().toLocaleLowerCase());
  container.dataset.title = topic.name;
  barActions.append(
    iconButton("pencil", t("rename"), async () => {
      const name = await promptDialog(t("rename"), topic.name, { label: t("topicLabel"), action: t("save"), cancel: t("cancel"), required: true, invalid: taken });
      if (name) attempt(() => renameTopic(topic.id, name));
    }),
    iconButton("trash", t("delete"), async () => {
      if (!(await confirmDialog(t("deleteTopic"), t("deleteTopicBody"), t("delete"), t("cancel")))) return;
      if (await attempt(() => deleteTopic(topic.id))) goBack("/settings/topics");
    })
  );
  const sources = discovered.filter((source) => source.topic === topic.id);
  if (sources.length === 0) {
    const empty = emptyState("sparkles", t("noAiSources"), t("noAiSourcesHint"));
    empty.classList.add("page");
    container.append(empty);
    return;
  }
  const rows = el(
    "div",
    { class: "list" },
    sources.map((source) => {
      const toggle = switchInput(!source.muted, async (next) => {
        toggle.disabled = true;
        const ok = await attempt(() => muteSource(source.id, !next));
        if (!ok) {
          toggle.checked = !next;
          toggle.disabled = false;
        }
      });
      return el("label", { class: "list-item", "data-key": source.id }, [lines(source.title, host(source.site)), toggle]);
    })
  );
  container.append(section(t("aiSources"), rows));
}

const FAILING_THRESHOLD = 3;

export function renderSourceList(container) {
  const { sources } = appState();
  const createSource = async () => {
    const url = await promptDialog(t("newSource"), "", { label: t("sourceLabel"), action: t("add"), cancel: t("cancel"), required: true, input: { inputMode: "url", autocapitalize: "none", spellcheck: false, autocorrect: false } });
    if (!url) return;
    snackbar(t("sourceSearching"));
    try {
      const added = await addSource(url);
      if (added) {
        writeLocal("news.source", null);
        snackbar(t("sourceAdded"));
      }
    } catch (error) {
      snackbar(error.code === "no_feed" ? t("noFeed") : t("actionFailed"));
    }
  };
  const detail = (source) => {
    const name = host(source.site);
    if ((source.failures || 0) < FAILING_THRESHOLD) return name;
    return name ? `${name} · ${t("sourceUnavailable")}` : t("sourceUnavailable");
  };
  const rows = el(
    "div",
    { class: "list" },
    sources.map((source) =>
      manageRow(source.id, source.title, detail(source), {
        onRename: async () => {
          const title = await promptDialog(t("rename"), source.title, { label: t("namePlaceholder"), action: t("save"), cancel: t("cancel"), required: true });
          if (title) attempt(() => renameSource(source.id, title));
        },
        onDelete: async () => {
          if (await confirmDialog(t("deleteSource"), t("deleteSourceBody"), t("delete"), t("cancel"))) attempt(() => deleteSource(source.id));
        },
        draggable: sources.length > 1
      })
    )
  );
  if (sources.length) rows.append(addRow(t("newSource"), createSource));
  manageList(
    container,
    t("sources"),
    sortable(rows, (ids) => attempt(() => orderSources(ids))),
    emptyState("news", t("noSources"), t("sourcesEmptyHint"), el("button", { class: "btn", type: "button", text: t("newSource"), onclick: createSource }))
  );
}
