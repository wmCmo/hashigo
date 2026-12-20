import { APP_VERSION } from "./version.js";

/**
 * "send feedback" (decisions 88 and 90): one form, used by the sidebar row and the row
 * in settings. It is Zach's own Suisei form; the version and device ride in the link
 * and fill the form's hidden fields of the same names, so a report says what it ran on.
 */
export const FEEDBACK_FORM = "https://wmcmo.github.io/suisei/app.html?form=f5d9mmdme5bkgvbj8";

export function feedbackHref(version = APP_VERSION, agent = navigator.userAgent): string {
  return `${FEEDBACK_FORM}&version=${encodeURIComponent(version)}&device=${encodeURIComponent(agent)}`;
}

/** In a new tab, so the card the person was on is still there when they come back. */
export function openFeedback(): void {
  window.open(feedbackHref(), "_blank", "noopener");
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
  note.textContent = "Something broken, confusing or missing? Tell me: it opens a short form with your app version filled in.";
  const button = document.createElement("button");
  button.type = "button";
  button.className = "gcard-op";
  button.textContent = "send feedback";
  button.addEventListener("click", openFeedback);
  wrap.append(label, note, button);
  return wrap;
}
