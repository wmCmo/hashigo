import type { Glance, GlanceDay, GlanceDeck } from "../src/dashboard/index.js";
import { LEFT_OPEN_MS, spokenTime } from "../src/dashboard/active-time.js";
import { heatBin, heatDates, heatThresholds } from "../src/dashboard/heat.js";
import { RANGES, rangeView, type StudyRange, type StudySpan } from "../src/dashboard/ranges.js";
import { recallOf, type RecallDay } from "../src/dashboard/recall.js";
import { bareLayer, closeIfTop, pushLayer } from "./layers.js";
import type { ReplyFor } from "./protocol.js";
import { closeSidebar } from "./sidebar.js";
import { setIcon } from "./icons.js";
import { say } from "./ui.js";
import { ask } from "./worker-client.js";

export const LOW_RECALL = 0.85;
const LOW_RECALL_LEGEND = `under ${Math.round(LOW_RECALL * 100)}% remembered, not counting new cards`;
const LEFT_OPEN_RULE = `cards open over ${LEFT_OPEN_MS / 60_000} min not counted`;

const leftOpenNote = (count: number): string =>
  count === 0
    ? LEFT_OPEN_RULE
    : `${count.toLocaleString()} ${count === 1 ? "card" : "cards"} open over ${LEFT_OPEN_MS / 60_000} min not counted`;

const RANGE_NAMES: Record<StudyRange, string> = {
  "14d": "14 days",
  "12w": "12 weeks",
  "12m": "12 months",
};
const BEFORE_NAMES: Record<StudyRange, string> = {
  "14d": "14 days before",
  "12w": "12 weeks before",
  "12m": "a year earlier",
};
let studyRange: StudyRange = "14d";

const pct = (r: number | null): string => (r === null ? "—" : `${(100 * r).toFixed(1)}%`);

/** One rule for every "remembered" on this page: a new card's first press is not counted. */
const rememberedNote = (day: RecallDay): string => {
  const recall = recallOf(day);
  return recall === null ? "all new" : `${pct(recall)} remembered`;
};

export async function openDashboard(): Promise<void> {
  closeSidebar();

  const root = document.createElement("div");
  root.className = "layer layer-edit layer-glance";
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-modal", "true");
  root.setAttribute("aria-label", "dashboard");

  const backdrop = document.createElement("div");
  backdrop.className = "layer-backdrop";
  backdrop.addEventListener("click", () => closeIfTop(root));
  root.appendChild(backdrop);

  const panel = document.createElement("div");
  panel.className = "layer-panel";
  const head = document.createElement("div");
  head.className = "layer-head";
  const title = document.createElement("span");
  title.textContent = "dashboard";
  const close = document.createElement("button");
  close.type = "button";
  close.className = "layer-close";
  close.setAttribute("aria-label", "close the dashboard");
  setIcon(close, "x");
  close.addEventListener("click", () => closeIfTop(root));
  head.append(title, close);
  panel.appendChild(head);

  const body = document.createElement("div");
  body.className = "layer-body";
  panel.appendChild(body);
  root.appendChild(panel);

  body.setAttribute("aria-busy", "true");
  body.appendChild(glanceSkeleton());
  pushLayer(bareLayer(root));
  close.focus();

  let reply: ReplyFor["glance"];
  try {
    reply = await ask<"glance">({ kind: "glance" });
  } catch (cause) {
    closeIfTop(root);
    say((cause as Error).message, true);
    return;
  }
  if (!root.isConnected) return;
  const g = reply.glance;
  title.title = `${reply.elapsedMs.toFixed(0)} ms`;
  body.replaceChildren();
  body.removeAttribute("aria-busy");

  body.appendChild(
    glanceTiles([
      ["due now", g.today.due.toLocaleString(), `${g.today.fresh} new waiting`],
      [
        "done today",
        g.today.reviews.toLocaleString(),
        g.today.reviews === 0 ? "not started" : rememberedNote(g.today),
      ],
      [
        "streak",
        `${g.streakDays}`,
        g.today.reviews === 0 && g.streakDays > 0 ? "through yesterday" : "days",
      ],
      [
        "learned",
        g.collection.learned.toLocaleString(),
        `of ${g.collection.live.toLocaleString()} live · ` +
          `${(g.collection.live - g.collection.learned).toLocaleString()} to go`,
      ],
      ["active time today", spokenTime(g.today.activeMs), leftOpenNote(g.today.leftOpen)],
    ]),
  );

  body.appendChild(glanceHead("reviews a day, last 12 months"));
  body.appendChild(glanceHeat(g.days, g.today.date));
  const { ranges, reviews, active, fresh } = glanceHistory(g);
  // Filled in after: playing the queue forward takes a moment, the rest must not wait.
  const priority = glanceLegendPlain("優先 · counting…");
  void ask<"priorityOutlook">({ kind: "priorityOutlook" }).then(
    (answer) => {
      priority.textContent = answer.line;
      priority.title = `${answer.elapsedMs.toFixed(0)} ms`;
    },
    () => priority.remove(),
  );

  const scheduled = glanceSection(
    glanceHead("scheduled, next 14 days"),
    glanceBars(
      g.forecast.map((day) => ({
        label: day.date.slice(5),
        value: day.due,
        good: null,
        detail: `${day.date} · ${day.due.toLocaleString()} due`,
      })),
    ),
  );

  const learned = glanceSection(
    glanceHead("tracks learned, last 12 months"),
    glanceBars(
      g.learnedByMonth.map((month) => ({
        label: month.month.slice(5),
        value: month.learned,
        good: null,
        detail:
          `${month.month} · ${month.learned.toLocaleString()} learned · ` +
          `${month.cumulative.toLocaleString()} in all`,
      })),
    ),
  );

  const decks = glanceSection(glanceHead("learned by deck"), glanceDecks(g.decks));
  decks.classList.add("is-decks");

  const windows = glanceSection(
    glanceHead("windows"),
    glanceTiles([
      [
        "last 30 days",
        g.last30.reviews.toLocaleString(),
        `${pct(recallOf(g.last30))} · ${g.last30.activeDays} active days`,
      ],
      [
        "all time",
        g.allTime.reviews.toLocaleString(),
        `${pct(recallOf(g.allTime))} · ${g.allTime.firstDate ?? "—"} → ${g.allTime.lastDate ?? "—"}`,
      ],
    ]),
  );

  const note = document.createElement("p");
  note.className = "settings-note";
  note.textContent =
    `The full report (retention by interval, deck and track, the heatmap, the ` +
    `long-interval outlook) reads the whole history, and nothing can be graded ` +
    `while it builds. ` +
    (dashboardLastMs === null
      ? `On a desktop it took 81 seconds.`
      : `Last time here: ${(dashboardLastMs / 1000).toFixed(0)} seconds.`);
  const full = document.createElement("button");
  full.type = "button";
  full.className = "gcard-op";
  full.textContent = "build the full report";
  full.addEventListener("click", () => void buildDashboard());
  const report = glanceSection(glanceHead("the four-year report"), note, full);

  body.append(
    ranges,
    glanceGrid(reviews, active, glanceSection(fresh, priority), scheduled, learned, decks, windows, report),
  );
}

function glanceSection(...parts: readonly HTMLElement[]): HTMLElement {
  const section = document.createElement("div");
  section.className = "glance-section";
  section.append(...parts);
  return section;
}

/** One column on a phone, two on a laptop. The order here is the phone's. */
function glanceGrid(...sections: readonly HTMLElement[]): HTMLElement {
  const grid = document.createElement("div");
  grid.className = "glance-grid";
  grid.append(...sections);
  return grid;
}

function glanceSkeleton(): HTMLElement {
  const wrap = document.createElement("div");
  wrap.className = "glance-skeleton";
  wrap.setAttribute("aria-hidden", "true");
  wrap.appendChild(
    glanceTiles([
      ["due now", "000", "0,000 new waiting"],
      ["done today", "000", "00.0% remembered"],
      ["streak", "00", "through yesterday"],
      ["learned", "0,000", "of 00,000 live · 0,000 to go"],
      ["active time today", "0h 00m", LEFT_OPEN_RULE],
    ]),
  );
  wrap.appendChild(glanceHead("reviews a day, last 12 months"));
  wrap.appendChild(glanceHeat([], new Date().toISOString().slice(0, 10)));
  wrap.appendChild(glanceRanges(() => {}));
  const charts: readonly (readonly [string, readonly number[]])[] = [
    ["reviews", [50, 42, 44, 6, 96, 90, 90, 90, 86, 90, 90, 92, 90, 6]],
    ["active time", [60, 48, 52, 6, 80, 74, 70, 88, 64, 72, 76, 96, 84, 6]],
    ["new tracks · 00 a day", [100, 100, 100, 0, 100, 90, 100, 40, 100, 100, 0, 100, 100, 70]],
    ["scheduled, next 14 days", [96, 84, 46, 60, 46, 76, 40, 66, 70, 90, 40, 64, 46, 54]],
  ];
  const sections = charts.map(([heading, heights]) => {
    const section = glanceSection(glanceHead(heading));
    if (heading !== "scheduled, next 14 days") section.appendChild(glanceCompare("0,000", "14 days before: 0,000"));
    section.appendChild(
      glanceBars(heights.map((value) => ({ label: "00", value, good: null, detail: "0000-00-00 · 00 reviews" }))),
    );
    if (heading === "reviews") section.appendChild(glanceLegend(LOW_RECALL_LEGEND));
    if (heading === "active time") section.appendChild(glanceLegendPlain(LEFT_OPEN_RULE));
    if (heading.startsWith("new tracks")) {
      section.appendChild(glanceLegendPlain("優先 · 00 waiting · 00 pieces first · all seen ~Mon 00 Dec"));
    }
    return section;
  });
  wrap.appendChild(glanceGrid(...sections));
  for (const control of wrap.querySelectorAll("button")) control.disabled = true;
  for (const chart of wrap.querySelectorAll(".glance-heat")) chart.removeAttribute("tabindex");
  const status = document.createElement("span");
  status.className = "visually-hidden";
  status.textContent = "loading the dashboard";
  const live = document.createElement("div");
  live.setAttribute("role", "status");
  live.appendChild(status);
  const outer = document.createElement("div");
  outer.append(live, wrap);
  return outer;
}

/** The three charts the range picker drives, redrawn in place from days already loaded. */
function glanceHistory(
  g: Glance,
): { ranges: HTMLElement; reviews: HTMLElement; active: HTMLElement; fresh: HTMLElement } {
  const reviews = glanceSection();
  const active = glanceSection();
  const fresh = document.createElement("div");
  const draw = (): void => {
    const view = rangeView(g.days, g.today.date, studyRange);
    const before = BEFORE_NAMES[studyRange];
    const daily = studyRange === "14d";
    const compare = (value: (span: StudySpan) => string): HTMLElement =>
      glanceCompare(
        value(view.total),
        view.before.reviews === 0 ? `${before}: nothing reviewed` : `${before}: ${value(view.before)}`,
      );
    const when = (span: StudySpan): string => {
      if (span.from === span.to) return span.from;
      return studyRange === "12m" ? span.from.slice(0, 7) : `${span.from} to ${span.to.slice(5)}`;
    };
    const tick = (span: StudySpan): string =>
      studyRange === "12m" ? span.from.slice(5, 7) : span.from.slice(5);
    const column = (span: StudySpan, value: number, detail: string): GlanceColumn => ({
      label: tick(span),
      value,
      good: null,
      detail: `${when(span)} · ${span.reviews === 0 ? "nothing reviewed" : detail}`,
    });
    const count = (n: number): string => n.toLocaleString();

    reviews.replaceChildren(
      glanceHead("reviews"),
      compare((span) => (span.reviews === 0 ? "0" : `${count(span.reviews)}, ${rememberedNote(span)}`)),
      glanceBars(
        view.bars.map((span) => ({
          ...column(
            span,
            span.reviews,
            `${count(span.reviews)} reviews · ${rememberedNote(span)}` +
              (span.firsts === 0 || recallOf(span) === null ? "" : ` · ${count(span.firsts)} new`),
          ),
          good: recallOf(span),
        })),
      ),
      glanceLegend(LOW_RECALL_LEGEND),
    );
    active.replaceChildren(
      glanceHead("active time"),
      compare((span) => spokenTime(span.activeMs)),
      glanceBars(
        view.bars.map((span) =>
          column(
            span,
            span.activeMs,
            spokenTime(span.activeMs) +
              (span.leftOpen === 0 ? "" : ` · ${count(span.leftOpen)} left open`),
          ),
        ),
      ),
      glanceLegendPlain(LEFT_OPEN_RULE),
    );
    fresh.replaceChildren(
      glanceHead(daily ? `new tracks · ${g.newLimit} a day` : "new tracks"),
      compare((span) => count(span.firsts)),
      // By the day, bars scale to the limit, so a full day reaches the top and a short one shows it.
      glanceBars(
        view.bars.map((span) =>
          column(
            span,
            span.firsts,
            !daily
              ? `${count(span.firsts)} new`
              : span.firsts === 0
                ? "no new tracks"
                : `${span.firsts} of ${g.newLimit} new${span.firsts >= g.newLimit ? " · full" : ""}`,
          ),
        ),
        daily ? g.newLimit : 0,
      ),
    );
    if (daily) {
      const full = view.bars.filter((span) => span.firsts >= g.newLimit).length;
      fresh.appendChild(glanceLegendPlain(`${full} full ${full === 1 ? "day" : "days"} of 14`));
    }
  };
  draw();
  return { ranges: glanceRanges(draw), reviews, active, fresh };
}

function glanceRanges(changed: () => void): HTMLElement {
  const group = document.createElement("div");
  group.className = "glance-ranges";
  group.setAttribute("role", "group");
  group.setAttribute("aria-label", "how far back the charts go");
  const buttons = RANGES.map((range) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "glance-range";
    button.textContent = RANGE_NAMES[range];
    button.setAttribute("aria-pressed", String(range === studyRange));
    button.addEventListener("click", () => {
      studyRange = range;
      for (const other of buttons) other.setAttribute("aria-pressed", String(other === button));
      changed();
    });
    return button;
  });
  group.append(...buttons);
  return group;
}

function glanceCompare(now: string, before: string): HTMLElement {
  const line = document.createElement("p");
  line.className = "glance-compare";
  const total = document.createElement("b");
  total.textContent = now;
  const earlier = document.createElement("span");
  earlier.textContent = before;
  line.append(total, earlier);
  return line;
}

const SVG = "http://www.w3.org/2000/svg";

/** A column a week, Monday at the top. One drawing, not 371 buttons: a press or a drag
 *  finds its day from where it lands, and the arrow keys walk day by day. */
function glanceHeat(days: readonly GlanceDay[], today: string): HTMLElement {
  const dates = heatDates(today);
  const shown = new Set(dates);
  const byDate = new Map(days.filter((day) => shown.has(day.date)).map((day) => [day.date, day]));
  const active = [...byDate.values()];
  const thresholds = heatThresholds(active);
  const weeks = Math.ceil(dates.length / 7);

  const wrap = document.createElement("div");
  const readout = document.createElement("output");
  readout.className = "glance-read";
  readout.setAttribute("aria-live", "polite");

  const months = document.createElement("div");
  months.className = "glance-heat-months";
  months.setAttribute("aria-hidden", "true");
  dates.forEach((date, index) => {
    // The last weeks have no room for a name after them.
    if (!date.endsWith("-01") || Math.floor(index / 7) > weeks - 3) return;
    const label = document.createElement("span");
    label.textContent = date.slice(5, 7);
    label.style.left = `${((100 * Math.floor(index / 7)) / weeks).toFixed(2)}%`;
    months.appendChild(label);
  });

  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("class", "glance-heat");
  svg.setAttribute("viewBox", `0 0 ${weeks * 10} 70`);
  svg.setAttribute("tabindex", "0");
  svg.setAttribute("role", "group");
  svg.setAttribute("aria-label", "reviews a day, last 12 months. Arrow keys move by day and week.");
  const cells = dates.map((date, index) => {
    const cell = document.createElementNS(SVG, "rect");
    cell.setAttribute("x", String(Math.floor(index / 7) * 10 + 0.75));
    cell.setAttribute("y", String((index % 7) * 10 + 0.75));
    cell.setAttribute("width", "8.5");
    cell.setAttribute("height", "8.5");
    cell.setAttribute("class", `heat-${heatBin(byDate.get(date)?.reviews ?? 0, thresholds)}`);
    svg.appendChild(cell);
    return cell;
  });

  let picked = dates.length - 1;
  const pick = (at: number): void => {
    const date = dates[at];
    if (date === undefined) return;
    cells[picked]?.classList.remove("is-picked");
    cells[at]?.classList.add("is-picked");
    picked = at;
    const day = byDate.get(date);
    readout.textContent =
      day === undefined
        ? `${date} · nothing reviewed`
        : `${date} · ${day.reviews.toLocaleString()} reviews · ${spokenTime(day.activeMs)}`;
  };
  const pickUnder = (event: PointerEvent): void => {
    const box = svg.getBoundingClientRect();
    const week = Math.floor(((event.clientX - box.left) / box.width) * weeks);
    const weekday = Math.floor(((event.clientY - box.top) / box.height) * 7);
    if (week < 0 || week >= weeks || weekday < 0 || weekday > 6) return;
    pick(week * 7 + weekday);
  };
  svg.addEventListener("pointerdown", pickUnder);
  svg.addEventListener("pointermove", pickUnder);
  svg.addEventListener("keydown", (event) => {
    const step = { ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1 }[event.key];
    if (step === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    pick(picked + step);
  });
  pick(picked);

  const legend = document.createElement("p");
  legend.className = "glance-legend glance-heat-key";
  const [low, middle, high] = thresholds;
  [`1–${low}`, `–${middle}`, `–${high}`, `${high + 1}+`].forEach((text, index) => {
    const key = document.createElement("span");
    const swatch = document.createElement("i");
    swatch.className = `heat-${index + 1}`;
    swatch.setAttribute("aria-hidden", "true");
    key.append(swatch, document.createTextNode(text));
    legend.appendChild(key);
  });
  const studied = document.createElement("span");
  studied.textContent = `${active.length.toLocaleString()} days studied of ${dates.length.toLocaleString()}`;
  legend.appendChild(studied);

  wrap.append(readout, months, svg, legend);
  return wrap;
}

function glanceHead(text: string): HTMLElement {
  const head = document.createElement("h3");
  head.className = "tpl-head";
  head.textContent = text;
  return head;
}

function glanceLegend(text: string): HTMLElement {
  const legend = document.createElement("p");
  legend.className = "glance-legend";
  const swatch = document.createElement("span");
  swatch.className = "glance-swatch";
  swatch.setAttribute("aria-hidden", "true");
  legend.append(swatch, document.createTextNode(text));
  return legend;
}

function glanceTiles(rows: readonly (readonly [string, string, string])[]): HTMLElement {
  const grid = document.createElement("div");
  grid.className = "glance-tiles";
  for (const [label, value, note] of rows) {
    const tile = document.createElement("div");
    tile.className = "glance-tile";
    const l = document.createElement("span");
    l.className = "glance-label";
    l.textContent = label;
    const v = document.createElement("b");
    v.className = "glance-value";
    v.textContent = value;
    const n = document.createElement("i");
    n.className = "glance-note";
    n.textContent = note;
    tile.append(l, v, n);
    grid.appendChild(tile);
  }
  return grid;
}

function glanceDecks(decks: readonly GlanceDeck[]): HTMLElement {
  const wrap = document.createElement("div");
  const readout = document.createElement("output");
  readout.className = "glance-read is-sticky";
  readout.setAttribute("aria-live", "polite");
  const list = document.createElement("div");
  list.className = "glance-decks";
  const rows: HTMLButtonElement[] = [];
  const pick = (at: number): void => {
    const deck = decks[at];
    if (deck === undefined) return;
    rows.forEach((row, index) => {
      row.classList.toggle("is-picked", index === at);
      row.setAttribute("aria-pressed", String(index === at));
    });
    readout.textContent =
      `${deck.path.slice(deck.path.lastIndexOf("/") + 1)} · ${deck.wellKnown.toLocaleString()} well known · ` +
      `${deck.learned.toLocaleString()} learned · ${deck.live.toLocaleString()} in all`;
  };
  decks.forEach((deck, index) => {
    const row = document.createElement("button");
    row.type = "button";
    row.className = "glance-deck";
    row.style.setProperty("--deck-depth", `${deck.depth}`);

    const name = document.createElement("span");
    name.className = "glance-deck-name";
    name.textContent = deck.path.slice(deck.path.lastIndexOf("/") + 1);
    name.title = deck.path;

    const track = document.createElement("span");
    track.className = "glance-deck-track";
    const share = (n: number): string => `${(deck.live === 0 ? 0 : (100 * n) / deck.live).toFixed(1)}%`;
    const fill = document.createElement("i");
    fill.className = "glance-deck-fill";
    fill.style.width = share(deck.learned);
    if (deck.learned === deck.live && deck.live > 0) fill.classList.add("is-done");
    const known = document.createElement("i");
    known.className = "glance-deck-known";
    known.style.width = share(deck.wellKnown);
    track.append(fill, known);

    const count = document.createElement("span");
    count.className = "glance-deck-num";
    count.textContent = `${deck.learned.toLocaleString()}/${deck.live.toLocaleString()}`;

    row.append(name, track, count);
    row.setAttribute(
      "aria-label",
      `${deck.path} — ${deck.learned} of ${deck.live} tracks learned, ${deck.wellKnown} well known`,
    );
    row.addEventListener("click", () => pick(index));
    rows.push(row);
    list.appendChild(row);
  });
  pick(0);

  const legend = document.createElement("p");
  legend.className = "glance-legend";
  const swatch = document.createElement("span");
  swatch.className = "glance-swatch is-known";
  swatch.setAttribute("aria-hidden", "true");
  legend.append(swatch, document.createTextNode("well known: a year or more between reviews"));
  wrap.append(readout, list, legend);
  return wrap;
}

interface GlanceColumn {
  readonly label: string;
  readonly value: number;
  readonly good: number | null;
  readonly detail: string;
}

function glanceLegendPlain(text: string): HTMLElement {
  const legend = document.createElement("p");
  legend.className = "glance-legend";
  legend.textContent = text;
  return legend;
}

function glanceBars(days: readonly GlanceColumn[], ceiling = 0): HTMLElement {
  const chart = document.createElement("div");
  chart.className = "glance-chart";
  const readout = document.createElement("output");
  readout.className = "glance-read";
  readout.setAttribute("aria-live", "polite");
  const bars = document.createElement("div");
  bars.className = "glance-bars";
  chart.append(readout, bars);

  const peak = Math.max(1, ceiling, ...days.map((day) => day.value));
  const columns: HTMLButtonElement[] = [];
  const pick = (at: number): void => {
    columns.forEach((column, index) => {
      column.classList.toggle("is-picked", index === at);
      column.setAttribute("aria-pressed", index === at ? "true" : "false");
    });
    readout.textContent = days[at]?.detail ?? "";
  };

  days.forEach((day, index) => {
    const column = document.createElement("button");
    column.type = "button";
    column.className = "glance-col";
    column.title = day.detail;
    column.setAttribute("aria-label", day.detail);
    column.setAttribute("aria-pressed", "false");
    const bar = document.createElement("i");
    bar.className = "glance-bar";
    bar.style.height = `${Math.max(2, Math.round((100 * day.value) / peak))}%`;
    if (day.good !== null && day.good < LOW_RECALL) bar.classList.add("is-low");
    const label = document.createElement("span");
    label.className = "glance-tick";
    label.textContent = day.label;
    column.append(bar, label);
    column.addEventListener("pointerdown", () => pick(index));
    column.addEventListener("click", () => pick(index));
    columns.push(column);
    bars.appendChild(column);
  });

  if (days.length > 0) pick(days.length - 1);
  return chart;
}

async function buildDashboard(): Promise<void> {
  say("building the dashboard — the database is busy until it finishes…");
  let reply: ReplyFor["dashboard"];
  try {
    reply = await ask<"dashboard">({ kind: "dashboard", locale: dashboardLocale });
  } catch (cause) {
    say((cause as Error).message, true);
    return;
  }
  dashboardLastMs = reply.elapsedMs;

  const root = document.createElement("div");
  root.className = "layer layer-dashboard";
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-modal", "true");
  root.setAttribute("aria-label", "dashboard");

  const backdrop = document.createElement("div");
  backdrop.className = "layer-backdrop";
  backdrop.addEventListener("click", () => closeIfTop(root));
  root.appendChild(backdrop);

  const panel = document.createElement("div");
  panel.className = "layer-panel";
  const head = document.createElement("div");
  head.className = "layer-head";
  const title = document.createElement("span");
  title.textContent = "dashboard · full report";
  title.title = `${(reply.bytes / 1024).toFixed(0)} KB · ${reply.elapsedMs.toFixed(0)} ms`;

  const ops = document.createElement("div");
  ops.className = "layer-ops";
  const language = document.createElement("button");
  language.type = "button";
  language.className = "layer-op";
  language.textContent = dashboardLocale === "ja" ? "English" : "日本語";
  language.addEventListener("click", () => {
    dashboardLocale = dashboardLocale === "ja" ? "en" : "ja";
    closeIfTop(root);
    void buildDashboard();
  });
  ops.appendChild(language);

  const close = document.createElement("button");
  close.type = "button";
  close.className = "layer-close";
  close.setAttribute("aria-label", "close the dashboard");
  setIcon(close, "x");
  close.addEventListener("click", () => closeIfTop(root));
  head.append(title, ops, close);
  panel.appendChild(head);

  const frame = document.createElement("iframe");
  frame.className = "dashboard-frame";
  frame.setAttribute("title", "dashboard");
  frame.setAttribute("sandbox", "");
  frame.srcdoc = reply.html;
  panel.appendChild(frame);
  root.appendChild(panel);

  pushLayer(bareLayer(root));
  close.focus();
}

let dashboardLocale = "en";

let dashboardLastMs: number | null = null;
