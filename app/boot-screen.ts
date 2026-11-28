import {
  climbFrame,
  etaLabel,
  GATE_MS,
  railX,
  readout,
  restFrame,
  rungMix,
  slotY,
  STALL_AFTER_MS,
  type Phase,
  type Rung,
  type Sample,
} from "./sync-climb.js";
import { el } from "./dom.js";
import { line, mib } from "./ui.js";
import { IN_CLOUD } from "./cloud.js";
import { count } from "./plural.js";
import { secondsLeft, syncAtBoot } from "./sidebar.js";
import type { SyncProgress } from "./sync-client.js";
import type { AppMessage } from "./protocol.js";

// The boot screen's download readout and climbing-ladder mark, and the first sync.

const bootLog = el("bootlog");
const bootFetch = el("bootfetch");
const bootPhase = el("bootphase");
const bootBar = el("bootbar");
const bootFill = el("bootfill");
const bootGot = el("bootgot");
const bootRate = el("bootrate");
const bootEta = el("booteta");
const bootStall = el("bootstall");
const bootRungs = el("bootrungs");
const bootAccent = el("bootaccent");

const PHASE_WORDS: Readonly<Record<Phase, string>> = {
  connecting: "Connecting to your computer",
  downloading: "Downloading your cards",
  saving: "Saving to this device",
  ready: "Ready",
};

let fetchSamples: Sample[] = [];
let fetchStartedAt = 0;
let climbRaf: number | undefined;
let climbShownAt: number | null = null;
const fetchRows = new Map<string, { row: HTMLElement; fill: HTMLElement; label: HTMLElement }>();

function paintClimb(rungs: readonly Rung[]): void {
  const ns = "http://www.w3.org/2000/svg";
  bootRungs.replaceChildren(
    ...rungs
      .filter((rung) => rung.s >= -0.2 && rung.s <= 4.05)
      .map((rung) => {
        const y = slotY(rung.s);
        const [x1, x2] = railX(y);
        const path = document.createElementNS(ns, "path");
        path.setAttribute("d", `M${x1.toFixed(2)} ${y.toFixed(2)}H${x2.toFixed(2)}`);
        path.setAttribute("opacity", rung.op.toFixed(3));
        path.style.setProperty("--t", rungMix(rung.s).toFixed(3));
        return path;
      }),
  );
}

function startClimb(): void {
  if (climbShownAt !== null) return;
  climbShownAt = performance.now();
  bootFetch.hidden = false;
  bootAccent.setAttribute("opacity", "0");
  const quiet = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (quiet) {
    paintClimb(restFrame());
    return;
  }
  const tick = (now: number): void => {
    paintClimb(climbFrame(now - (climbShownAt ?? now)));
    climbRaf = requestAnimationFrame(tick);
  };
  climbRaf = requestAnimationFrame(tick);
}

export function stopClimb(): void {
  if (climbRaf !== undefined) cancelAnimationFrame(climbRaf);
  climbRaf = undefined;
  climbShownAt = null;
  paintClimb(restFrame());
  bootAccent.removeAttribute("opacity");
  bootFetch.hidden = true;
}

function paintFetch(phase: Phase, message: Extract<AppMessage, { kind: "fetching" }>): void {
  const now = performance.now();
  const view = readout(phase, fetchSamples, message.total, now, fetchStartedAt);
  bootPhase.textContent =
    phase === "downloading"
      ? `${PHASE_WORDS[phase]} · ${message.index} of ${message.of}`
      : PHASE_WORDS[phase];
  bootBar.classList.toggle("sweep", view.fraction === null);
  bootFill.style.width = view.fraction === null ? "" : `${(view.fraction * 100).toFixed(1)}%`;
  bootGot.textContent =
    message.total === null
      ? mib(message.received)
      : `${mib(message.received)} of ${mib(message.total)}`;
  const first = fetchSamples[0];
  const last = fetchSamples[fetchSamples.length - 1];
  const seconds = first !== undefined && last !== undefined ? (last.at - first.at) / 1000 : 0;
  bootRate.textContent = view.stalled
    ? "stalled"
    : seconds > 0.5 && last !== undefined && first !== undefined
      ? `${((last.received - first.received) / seconds / 1048576).toFixed(1)} MB/s`
      : "";
  bootEta.textContent = etaLabel(view.etaSeconds);
  bootStall.hidden = !view.stalled;
  if (view.stalled) {
    bootStall.textContent = IN_CLOUD
      ? "Nothing has arrived for a while. The connection may have dropped."
      : "No data for a while. The transfer is still open — your computer may have gone " +
        "to sleep, or dropped off the tailnet.";
  }
}

export function showFetchProgress(message: Extract<AppMessage, { kind: "fetching" }>): void {
  let entry = fetchRows.get(message.url);
  if (entry === undefined) {
    fetchSamples = [];
    fetchStartedAt = performance.now();
    const row = document.createElement("div");
    row.className = "logline step fetchrow";
    const label = document.createElement("span");
    label.className = "fetchlabel";
    const track = document.createElement("span");
    track.className = "fetchtrack";
    const fill = document.createElement("span");
    fill.className = "fetchfill";
    track.appendChild(fill);
    row.append(label, track);
    bootLog.appendChild(row);
    bootLog.scrollTop = bootLog.scrollHeight;
    entry = { row, fill, label };
    fetchRows.set(message.url, entry);
  }

  const name = message.url.replace(/^\//, "");
  const pct = message.total === null ? null : Math.min(100, (message.received / message.total) * 100);
  entry.label.textContent =
    `${name} · ${message.index}/${message.of} · ` +
    (message.total === null
      ? mib(message.received)
      : `${mib(message.received)} of ${mib(message.total)}` +
        (pct === null ? "" : ` · ${pct.toFixed(0)}%`));
  entry.fill.style.width = pct === null ? "100%" : `${pct}%`;
  entry.row.classList.toggle("indeterminate", message.total === null && !message.done);
  entry.row.classList.toggle("good", message.done);

  fetchSamples.push({ at: performance.now(), received: message.received });
  if (fetchSamples.length > 600) fetchSamples.splice(0, fetchSamples.length - 600);
  if (performance.now() - fetchStartedAt >= GATE_MS) startClimb();
  if (climbShownAt !== null) {
    paintFetch(message.done ? "saving" : "downloading", message);
  }
}

const STAGE_WORDS: Readonly<Record<SyncProgress["stage"], string>> = {
  checking: "Checking your other devices",
  downloading: "Getting grades from your other devices",
  merging: "Merging them into this device",
  sending: "Sending this device's grades",
};
const bootSkip = el("bootskip");

export async function bootSync(): Promise<number> {
  const abort = new AbortController();
  const startedAt = performance.now();
  let latest: SyncProgress | null = null;
  let lastBytesAt = startedAt;
  let lastReceived = 0;
  let shownFraction = 0;

  const paint = (): void => {
    if (climbShownAt === null) return;
    const now = performance.now();
    const progress = latest;
    const stage = progress?.stage ?? "checking";
    bootPhase.textContent =
      stage === "downloading" || stage === "merging"
        ? `${STAGE_WORDS[stage]} · ${progress?.peer ?? 0} of ${progress?.peers ?? 0}`
        : STAGE_WORDS[stage];
    const eta = progress?.etaSeconds ?? null;
    let fraction: number | null = null;
    if (eta !== null) {
      const elapsed = (now - startedAt) / 1000;
      fraction = elapsed / (elapsed + eta);
    } else if (stage === "downloading" && progress !== null && progress.total > 0) {
      fraction = progress.received / progress.total;
    }
    if (fraction !== null) shownFraction = Math.max(shownFraction, Math.min(1, fraction));
    bootBar.classList.toggle("sweep", fraction === null);
    bootFill.style.width = fraction === null ? "" : `${(shownFraction * 100).toFixed(1)}%`;
    bootGot.textContent =
      progress === null || progress.total === 0
        ? ""
        : `${mib(progress.received)} of ${mib(progress.total)}`;
    bootRate.textContent = "";
    bootEta.textContent =
      eta !== null
        ? secondsLeft(eta)
        : stage === "merging"
          ? "first sync timed on this device — the next one will say how long"
          : "";
    const stalled = stage !== "merging" && now - lastBytesAt >= STALL_AFTER_MS;
    bootStall.hidden = !stalled;
    bootSkip.hidden = !stalled;
    if (stalled) {
      bootStall.textContent =
        "Nothing has arrived for a while. The connection may have dropped — you can " +
        "open with what is on this device and sync later.";
    }
  };

  const gate = window.setTimeout(() => {
    startClimb();
    paint();
  }, GATE_MS);
  const ticker = window.setInterval(paint, 1000);
  const skip = (): void => abort.abort();
  bootSkip.addEventListener("click", skip);

  try {
    const result = await syncAtBoot({
      signal: abort.signal,
      onProgress: (progress) => {
        if (progress.received !== lastReceived || progress.stage !== latest?.stage) {
          lastReceived = progress.received;
          lastBytesAt = performance.now();
        }
        latest = progress;
        paint();
      },
    });
    switch (result.kind) {
      case "offline":
        line("offline — opening with what is on this device; sync when you have signal", "step");
        break;
      case "unreachable":
        line(`could not sync (${result.detail}) — opening with what is on this device`, "bad");
        break;
      case "skipped":
        line("sync skipped — opening with what is on this device", "step");
        break;
      case "current":
        line("sync: nothing new from your other devices", "good");
        break;
      case "merged":
        line(
          `sync: ${count(result.reviewsAdded, "grade")} in from ${count(result.peers, "device")}`,
          result.failures.length > 0 ? "bad" : "good",
        );
        for (const failure of result.failures) line(failure, "bad");
        return result.reviewsAdded;
    }
    return 0;
  } finally {
    window.clearTimeout(gate);
    window.clearInterval(ticker);
    bootSkip.removeEventListener("click", skip);
    bootSkip.hidden = true;
    bootStall.hidden = true;
  }
}
