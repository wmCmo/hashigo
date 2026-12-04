import { fillVoiceFor } from "../src/generate/speech.js";
import { GOOGLE_VOICES } from "../src/generate/voices.js";
import { cloudHeaders, cloudUrl } from "./cloud.js";
import { bareLayer, closeIfTop, pushLayer } from "./layers.js";
import { pushUndo, refreshAfterOp } from "./ops.js";
import type { VoiceTarget } from "./protocol.js";
import { say } from "./ui.js";
import { ask } from "./worker-client.js";

// `samples`: the card's own speech (its word, then its sentence), so a voice is judged on the
// card it would speak, not on a fixed line (2026-12-04, 泥まみれだった).
export function openVoiceDialog(
  target: VoiceTarget,
  targetId: string,
  name: string,
  samples: readonly { readonly text: string; readonly lang: string | null }[] = [],
): void {
  const root = document.createElement("div");
  root.className = "layer layer-confirm";
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-modal", "true");
  root.setAttribute("aria-label", `voice for ${name}`);
  const backdrop = document.createElement("div");
  backdrop.className = "layer-backdrop";
  backdrop.addEventListener("click", () => closeIfTop(root));

  const panel = document.createElement("div");
  panel.className = "confirm-panel";
  const heading = document.createElement("h2");
  heading.textContent = `Voice for ${name}`;
  const text = document.createElement("p");
  text.textContent =
    (target === "deck"
      ? "Every card in this deck and the decks under it speaks NEW clips in this voice, "
      : "This card speaks NEW clips in this voice, ") +
    "unless a card or a closer deck sets its own. It only reaches speech in the " +
    "voice's own language. 'inherit' removes the override.";

  const select = document.createElement("select");
  select.className = "edit-input";
  select.setAttribute("aria-label", "voice");
  const inherit = document.createElement("option");
  inherit.value = "";
  inherit.textContent = "inherit — no override here";
  select.appendChild(inherit);
  for (const entry of GOOGLE_VOICES) {
    const option = document.createElement("option");
    option.value = entry.name;
    option.textContent = `${entry.lang} · ${entry.label}`;
    select.appendChild(option);
  }

  const price = document.createElement("p");
  price.className = "voice-price";
  price.textContent = "…";

  const bar = document.createElement("div");
  bar.className = "confirm-bar";
  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.textContent = "cancel";
  cancel.addEventListener("click", () => closeIfTop(root));
  const go = document.createElement("button");
  go.type = "button";
  go.textContent = "set voice";
  go.disabled = true;
  bar.append(cancel, go);
  const hear = document.createElement("button");
  hear.type = "button";
  hear.className = "gcard-op";
  hear.textContent = samples.length === 0 ? "▶ hear a sample" : "▶ hear this card";
  hear.title = samples.length === 0 ? "the voice's sample line" : samples.map((s) => s.text).join(" · ");
  hear.addEventListener("click", () => {
    const lang = samples[0]?.lang ?? "ja-JP";
    void hearVoice(select.value === "" ? fillVoiceFor(lang) : select.value, samples, hear);
  });

  let asked = 0;
  const reprice = async (): Promise<void> => {
    const ticket = ++asked;
    go.disabled = true;
    price.textContent = "pricing…";
    const voice = select.value === "" ? null : select.value;
    try {
      const reply = await ask<"voice">({ kind: "voice", target, targetId, voice, dry: true });
      if (ticket !== asked) return;
      const unchanged = voice === reply.previous;
      price.textContent = unchanged ? "This is what it is set to now." : reply.lines.join("\n\n");
      go.disabled = unchanged;
      go.className = reply.price.silenced > 0 ? "danger" : "";
      go.textContent = reply.price.silenced > 0 ? "set voice anyway" : "set voice";
    } catch (cause) {
      if (ticket === asked) price.textContent = (cause as Error).message;
    }
  };
  select.addEventListener("change", () => void reprice());

  go.addEventListener("click", () => {
    const voice = select.value === "" ? null : select.value;
    closeIfTop(root);
    void (async () => {
      try {
        const done = await ask<"voice">({ kind: "voice", target, targetId, voice, dry: false });
        say(done.describe);
        const back = done.previous;
        pushUndo({
          describe: done.describe,
          run: async () => {
            await ask<"voice">({ kind: "voice", target, targetId, voice: back, dry: false });
            await refreshAfterOp();
          },
        });
        await refreshAfterOp();
      } catch (cause) {
        say((cause as Error).message, true);
      }
    })();
  });

  panel.append(heading, text, select, hear, price, bar);
  root.append(backdrop, panel);
  pushLayer(bareLayer(root));

  void (async () => {
    try {
      const reply = await ask<"voice">({ kind: "voice", target, targetId, voice: null, dry: true });
      const current = reply.previous;
      if (current !== null && ![...select.options].some((option) => option.value === current)) {
        const option = document.createElement("option");
        option.value = current;
        option.textContent = `${current} — set before this list existed`;
        select.appendChild(option);
      }
      select.value = current ?? "";
      await reprice();
    } catch (cause) {
      price.textContent = (cause as Error).message;
    }
  })();
  select.focus();
}

async function hearVoice(
  voice: string,
  samples: readonly { readonly text: string }[],
  button: HTMLButtonElement,
): Promise<void> {
  button.disabled = true;
  const was = button.textContent;
  try {
    for (const sample of samples.length === 0 ? [{ text: "" }] : samples) {
      button.textContent = "…";
      const response = await fetch(cloudUrl("/generate/"), {
        method: "POST",
        headers: cloudHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ kind: "speech", preview: true, voice, ...(sample.text === "" ? {} : { text: sample.text }) }),
      });
      const body = (await response.json().catch(() => ({}))) as { audio?: string; mime?: string; error?: string; text?: string };
      if (!response.ok || typeof body.audio !== "string") throw new Error(body.error ?? `the server answered ${response.status}`);
      button.textContent = "♪";
      const clip = new Audio(`data:${body.mime ?? "audio/mpeg"};base64,${body.audio}`);
      await new Promise<void>((done) => {
        clip.addEventListener("ended", () => done(), { once: true });
        clip.addEventListener("error", () => done(), { once: true });
        void clip.play().catch(() => done());
      });
    }
    say(`${voice}${samples.length === 0 ? "" : ` — ${samples.map((s) => s.text).join(" · ")}`}`);
  } catch (cause) {
    say(`could not play ${voice}: ${(cause as Error).message}`, true);
  } finally {
    button.textContent = was;
    button.disabled = false;
  }
}
