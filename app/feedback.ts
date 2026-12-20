import { APP_VERSION } from "./version.js";

/**
 * "send feedback" (decision 88): one address, used by the sidebar row and the row in
 * settings. A PLACEHOLDER until Zach picks where feedback goes; `.invalid` can never
 * deliver, so a build that ships with it fails safe rather than mailing a stranger.
 */
export const FEEDBACK_ADDRESS = "feedback@hashigo.invalid";

/** A mailto with the version and device filled in, so a report says what it ran on. */
export function feedbackHref(version = APP_VERSION, agent = navigator.userAgent): string {
  const body = `\n\n—\nHashigo ${version}\n${agent}`;
  return `mailto:${FEEDBACK_ADDRESS}?subject=${encodeURIComponent("Hashigo feedback")}&body=${encodeURIComponent(body)}`;
}

export function openFeedback(): void {
  location.href = feedbackHref();
}

/** The settings row: a line saying what it is for, and the button. */
export function feedbackRow(): HTMLElement {
  const wrap = document.createElement("div");
  wrap.className = "edit-row";
  const label = document.createElement("span");
  label.className = "edit-label";
  label.textContent = "feedback";
  const note = document.createElement("p");
  note.className = "settings-note";
  note.textContent = "Something broken, confusing or missing? Tell me: it opens an email with your app version filled in.";
  const button = document.createElement("button");
  button.type = "button";
  button.className = "gcard-op";
  button.textContent = "send feedback";
  button.addEventListener("click", openFeedback);
  wrap.append(label, note, button);
  return wrap;
}
