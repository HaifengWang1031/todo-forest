// The Habitica section of the settings card and the RYA confirmation card:
// connect or disconnect the account, show the last sync and its error, start
// a pass by hand, settle yesterday's dailies and open habitica.com in the
// system browser. The credentials themselves never pass through here: the
// inputs hold them and settings.js writes them to their own file.

import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import * as settings from "../actions/settings.js";
import * as habiticaActions from "./habitica-actions.js";
import { timeOfDay } from "../strings/strings.js";
import { button, card, checkBox, inputRow, line, linkButton, sectionHead, stepper, subCard } from "../ui/ui.js";
import { cleanPeriodHours, stepPeriodHours } from "./sync-period.js";

const ERR_KINDS = new Set([
  "auth",
  "credentials",
  "network",
  "timeout",
  "rate-limit",
  "not-found",
  "validation",
  "server",
  "http",
  "protocol",
  "api",
]);
const FORM_ERRORS = new Set(["userId", "apiToken", "io"]);

function errorKind(error) {
  return error && typeof error === "object" && ERR_KINDS.has(error.kind) ? error.kind : "api";
}

function formErrorCode(code) {
  return FORM_ERRORS.has(code) ? code : "io";
}

function note(S, text, color = S.dim) {
  return line(S, text, { size: 10.5, color });
}

function webLinkButton(S, L, id = "tf-habitica-web") {
  return linkButton(S, {
    id,
    text: L.t("habitica.openWeb"),
    onClick: (c) => habiticaActions.openHabiticaWeb(c),
  });
}

// The user-adjustable period of the periodic check: a stepper walking the
// shared presets (1 h to 7 days, 24 h by default) and a one-line explanation.
function periodRow(v) {
  const { S, L, app } = v;
  const hours = cleanPeriodHours(app.state.settings.syncPeriodHours);
  return v_flex()
    .w_full()
    .gap(4)
    .child(
      h_flex()
        .w_full()
        .items_center()
        .justify_between()
        .child(div().text_size(11.8).text_color(S.text).child(L.t("set.syncPeriod")))
        .child(
          stepper(S, {
            idDec: "tf-sync-period-dec",
            idInc: "tf-sync-period-inc",
            value: L.t("fmt.hours", hours),
            width: 62,
            labelDec: L.t("a11y.dec", L.t("set.syncPeriod")),
            labelInc: L.t("a11y.inc", L.t("set.syncPeriod")),
            onDec: (c) => settings.setSyncPeriodHours(app, stepPeriodHours(hours, -1), c),
            onInc: (c) => settings.setSyncPeriodHours(app, stepPeriodHours(hours, 1), c),
          }),
        ),
    )
    .child(note(S, L.t("set.syncPeriodHint")));
}

function appendForm(v, el, connectId) {
  const { S, L, app } = v;
  const ui = app.ui.habitica;
  const label = ui.connecting
    ? L.t("habitica.connecting")
    : L.t(connectId === "tf-habitica-connect" ? "habitica.connect" : "habitica.reconnect");
  el.child(note(S, L.t("habitica.hint")));
  el.child(inputRow(S, app.habiticaUserInput, { id: "tf-habitica-user", label: L.t("habitica.userLabel") }));
  el.child(inputRow(S, app.habiticaTokenInput, { id: "tf-habitica-token", label: L.t("habitica.tokenLabel") }));
  el.child(note(S, L.t("habitica.tokenHint")));
  el.child(
    h_flex()
      .w_full()
      .items_center()
      .gap(8)
      .child(
        button(S, {
          id: connectId,
          text: label,
          height: 28,
          onClick: (c) => habiticaActions.connectHabitica(app, c),
        }),
      )
      .when(ui.habiticaFormError, (row) =>
        row.child(note(S, L.t("habitica.form." + formErrorCode(ui.habiticaFormError)), S.danger)),
      ),
  );
}

function renderForm(v) {
  const { S, L, app } = v;
  const habitica = app.habiticaController.habitica;
  const el = subCard(S, { gap: 6 }).id("tf-habitica");
  el.child(sectionHead(S, L.t("habitica.title"), null));
  if (habitica.status === "loading") {
    el.child(note(S, L.t("habitica.loading")));
    return el;
  }
  if (habitica.status === "unreadable") el.child(note(S, L.t("habitica.unreadable"), S.danger));
  else if (habitica.status === "io") el.child(note(S, L.t("habitica.form.io"), S.danger));
  appendForm(v, el, "tf-habitica-connect");
  el.child(webLinkButton(S, L));
  return el;
}

function renderConnected(v) {
  const { S, L, app } = v;
  const ui = app.ui.habitica;
  const habitica = app.habiticaController.habitica;
  const sync = app.habiticaController.sync;
  const h = app.state.habitica ?? {};
  const el = subCard(S, { gap: 6 }).id("tf-habitica");
  el.child(sectionHead(S, L.t("habitica.title"), L.t("habitica.connected", habitica.maskedId)));
  const last =
    h.lastSyncAt > 0 ? L.t("habitica.lastSync", timeOfDay(h.lastSyncAt, L)) : L.t("habitica.never");
  el.child(note(S, last));
  el.child(note(S, L.t("habitica.auto", L.t("fmt.hours", cleanPeriodHours(app.state.settings.syncPeriodHours)))));
  el.child(periodRow(v));
  const blocked = Number(h.blockedUntil) > v.now;
  if (blocked) {
    el.child(note(S, L.t("habitica.blocked", timeOfDay(h.blockedUntil, L)), S.danger));
    if (h.lastError?.message) el.child(note(S, h.lastError.message));
  } else if (h.lastError) {
    el.child(note(S, L.t("habitica.err." + errorKind(h.lastError)), S.danger));
    if (h.lastError.message) el.child(note(S, h.lastError.message));
  }
  const summary = sync.lastSummary;
  if (!blocked && summary && summary.done === false && summary.blocked !== true && !summary.error) {
    el.child(note(S, L.t("habitica.partial")));
  }
  el.child(webLinkButton(S, L));
  if (ui.editingHabitica) {
    appendForm(v, el, "tf-habitica-reconnect");
    el.child(
      linkButton(S, {
        id: "tf-habitica-edit-cancel",
        text: L.t("set.cancel"),
        onClick: (c) => habiticaActions.cancelEditHabitica(app, c),
      }),
    );
    return el;
  }
  el.child(
    h_flex()
      .w_full()
      .items_center()
      .gap(6)
      .child(
        button(S, {
          id: "tf-habitica-sync",
          text: L.t(sync.running ? "habitica.syncing" : "habitica.syncNow"),
          tone: "quiet",
          height: 28,
          onClick: (c) => habiticaActions.syncHabiticaNow(app, c),
        }),
      )
      .when(!sync.running && !sync.disconnecting, (row) =>
        row.child(
          linkButton(S, {
            id: "tf-habitica-edit",
            text: L.t("habitica.edit"),
            onClick: (c) => habiticaActions.editHabitica(app, c),
          }),
        ),
      )
      .child(
        linkButton(S, {
          id: "tf-habitica-disconnect",
          text: L.t("habitica.disconnect"),
          onClick: (c) => habiticaActions.requestDisconnect(app, c),
        }),
      ),
  );
  if (sync.disconnecting) el.child(note(S, L.t("habitica.disconnecting")));
  if (ui.confirmDisconnect) {
    el.child(
      v_flex()
        .gap(6)
        .pt(2)
        .child(div().text_size(11).text_color(S.muted).child(L.t("habitica.disconnectAsk")))
        .child(
          h_flex()
            .gap(8)
            .child(
              button(S, {
                id: "tf-habitica-disconnect-yes",
                text: L.t("habitica.disconnectYes"),
                tone: "danger",
                height: 28,
                onClick: (c) => habiticaActions.disconnectHabitica(app, c),
              }),
            )
            .child(
              button(S, {
                id: "tf-habitica-disconnect-no",
                text: L.t("set.cancel"),
                tone: "quiet",
                height: 28,
                onClick: (c) => habiticaActions.cancelDisconnect(app, c),
              }),
            ),
        ),
    );
  }
  if (ui.habiticaFormError === "io") {
    el.child(note(S, L.t("habitica.form.io"), S.danger));
  }
  return el;
}

export function renderRyaCard(v) {
  const { S, L, app, now } = v;
  if (app.habiticaController.habitica?.status !== "ready") return null;
  const h = app.state.habitica ?? {};
  const rya = h.rya;
  if (!rya?.needed) return null;
  const ui = app.ui.habitica ?? {};
  const sync = app.habiticaController.sync;
  const candidates = Array.isArray(rya.candidates) ? rya.candidates : [];
  const el = card(S).id("tf-rya");
  el.child(sectionHead(S, L.t("habitica.ryaTitle"), rya.day ? L.t("habitica.ryaDay", rya.day) : null));
  el.child(note(S, L.t("habitica.ryaBody")));
  if (candidates.length === 0) el.child(note(S, L.t("habitica.ryaEmpty")));
  for (const c of candidates) {
    const local = (app.state.dailies ?? []).find((d) => d?.habitica?.id === c.id);
    const label = local?.text || c.text || c.id;
    const checked = ui.ryaChecked?.[c.id] === true;
    el.child(
      h_flex()
        .w_full()
        .items_center()
        .gap(6)
        .child(
          checkBox(S, {
            id: "tf-rya-check-" + c.id,
            checked,
            label,
            onToggle: (cc) => habiticaActions.toggleRyaCandidate(app, c.id, cc),
          }),
        )
        .child(div().flex_1().min_w(0).text_size(11.5).text_color(S.text).child(label)),
    );
  }
  if (Number(h.blockedUntil) > now) {
    el.child(note(S, L.t("habitica.blocked", timeOfDay(h.blockedUntil, L)), S.danger));
  } else if (h.lastError) {
    el.child(note(S, L.t("habitica.err." + errorKind(h.lastError)), S.danger));
  }
  const confirmText = sync.running
    ? L.t("habitica.syncing")
    : candidates.length > 0
      ? L.t("habitica.ryaConfirm")
      : L.t("habitica.ryaStartDay");
  el.child(
    h_flex()
      .w_full()
      .items_center()
      .gap(8)
      .child(
        button(S, {
          id: "tf-rya-confirm",
          text: confirmText,
          height: 28,
          onClick: (c) => habiticaActions.confirmRya(app, c),
        }),
      )
      .child(webLinkButton(S, L, "tf-rya-web")),
  );
  return el;
}

export function renderHabiticaSection(v) {
  return v.app.habiticaController.habitica?.status === "ready" ? renderConnected(v) : renderForm(v);
}
