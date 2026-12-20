import { ask } from "./worker-client.js";
import { openConfirm, say } from "./ui.js";

/**
 * Who is signed in, and signing out (roadmap 2/8, decision 84).
 *
 * A device holds ONE account's cards: the local database has no owner column, so
 * the account it belongs to is remembered here, beside it in the same origin's
 * storage. Signing out syncs, then erases the local copy, so the next person to
 * sign in on this browser never sees, or uploads, the last one's cards.
 */

export interface Who {
  readonly user: string;
  readonly owner: boolean;
  readonly email?: string;
}

const ACCOUNT_KEY = "hashigo.account";
const ACCOUNT_LABEL_KEY = "hashigo.account-label";

/** The Worker's answer, or null where there is none (the dev server, the tailnet build). */
export async function whoami(): Promise<Who | null> {
  try {
    const response = await fetch("/whoami", { cache: "no-store" });
    if (!response.ok) return null;
    const body = (await response.json()) as Partial<Who>;
    return typeof body.user === "string" && typeof body.owner === "boolean" ? (body as Who) : null;
  } catch {
    return null;
  }
}

export function labelOf(who: Who): string {
  return who.email ?? (who.owner ? "the owner" : who.user);
}

export type DeviceCheck =
  | { readonly kind: "ok" }
  | { readonly kind: "other"; readonly heldLabel: string; readonly who: Who };

/** Bind this device to the signed-in account the first time; refuse a different one after. */
export function checkDevice(who: Who | null, storage: Storage = localStorage): DeviceCheck {
  if (who === null) return { kind: "ok" };
  const held = storage.getItem(ACCOUNT_KEY);
  if (held === null || held === who.user) {
    storage.setItem(ACCOUNT_KEY, who.user);
    storage.setItem(ACCOUNT_LABEL_KEY, labelOf(who));
    return { kind: "ok" };
  }
  return { kind: "other", heldLabel: storage.getItem(ACCOUNT_LABEL_KEY) ?? held, who };
}

/** Ends the session on the Worker; the browser follows its redirect to the sign-in page. */
function postSignOut(): void {
  const form = document.createElement("form");
  form.method = "post";
  form.action = "/auth/signout";
  document.body.appendChild(form);
  form.submit();
}

/** Erase this device's copy and every per-device note, then sign out. */
async function eraseAndSignOut(): Promise<void> {
  await ask<"reset">({ kind: "reset" });
  localStorage.clear();
  postSignOut();
}

/**
 * Delete my account (decision 89): the Worker removes everything it holds for this
 * user and refuses their other devices' sessions; this device's copy goes as at sign-out.
 */
export async function deleteAccount(fetcher: typeof fetch = fetch): Promise<boolean> {
  const response = await fetcher("/account/delete", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ confirm: "delete" }),
  }).catch(() => null);
  return response !== null && response.ok;
}

async function deleteAndLeave(): Promise<void> {
  if (!(await deleteAccount())) {
    say("Couldn't reach the server, so nothing was deleted. Try again when you're online.", true);
    return;
  }
  await ask<"reset">({ kind: "reset" });
  localStorage.clear();
  window.location.href = "/unlock?error=deleted";
}

/** Privacy · Terms, as on the sign-in page. */
function legalLinks(): HTMLElement {
  const line = document.createElement("p");
  line.className = "settings-note account-legal";
  const privacy = document.createElement("a");
  privacy.href = "/privacy";
  privacy.textContent = "Privacy";
  const terms = document.createElement("a");
  terms.href = "/terms";
  terms.textContent = "Terms";
  line.append(privacy, " · ", terms);
  return line;
}

/** Replaces the boot screen when the device holds another account's cards. */
export function showDeviceGuard(host: HTMLElement, check: Extract<DeviceCheck, { kind: "other" }>): void {
  const section = document.createElement("section");
  section.className = "account-guard";
  const heading = document.createElement("h2");
  heading.textContent = `This device holds ${check.heldLabel}'s cards`;
  const body = document.createElement("p");
  body.textContent =
    `You signed in as ${labelOf(check.who)}. A device keeps one account's cards at a time, ` +
    `so nothing here is sent to your account. Using it as ${labelOf(check.who)} removes ` +
    `${check.heldLabel}'s copy from this device; anything of theirs that hadn't synced is lost.`;
  const row = document.createElement("div");
  row.className = "done-actions";
  const use = document.createElement("button");
  use.type = "button";
  use.textContent = `use this device as ${labelOf(check.who)}`;
  use.addEventListener("click", () => {
    use.disabled = true;
    void ask<"reset">({ kind: "reset" }).then(() => {
      localStorage.clear();
      window.location.reload();
    });
  });
  const back = document.createElement("button");
  back.type = "button";
  back.textContent = `sign back in as ${check.heldLabel}`;
  back.addEventListener("click", postSignOut);
  row.append(use, back);
  section.append(heading, body, row);
  // Keep the lockup; the boot log underneath has nothing to say yet.
  for (const child of host.children) if (!child.classList.contains("boot-lockup")) (child as HTMLElement).hidden = true;
  host.append(section);
}

/**
 * The account row at the top of settings. `push` sends this device's whole payload;
 * it is the sidebar's, passed in so this module needs no sync wiring of its own.
 */
export function accountRow(push: () => Promise<unknown>): HTMLElement {
  const wrap = document.createElement("div");
  wrap.className = "edit-row account-row";
  const label = document.createElement("span");
  label.className = "edit-label";
  label.textContent = "account";
  const who = document.createElement("p");
  who.className = "settings-note";
  who.textContent = "…";
  const out = document.createElement("button");
  out.type = "button";
  out.className = "gcard-op account-signout";
  out.textContent = "sign out";
  // Never for the owner (decision 89): shown only once /whoami says this is someone else.
  const erase = document.createElement("button");
  erase.type = "button";
  erase.className = "gcard-op danger account-delete";
  erase.textContent = "delete my account";
  erase.hidden = true;
  erase.addEventListener("click", () =>
    openConfirm(
      "Delete your account?",
      "Every card, review and setting in your account is deleted from the server and from this " +
        "device, and your other devices are signed out. This can't be undone. Export a backup " +
        "first if you might want them back.",
      "delete my account",
      () => void deleteAndLeave(),
    ),
  );
  wrap.append(label, who, out, erase, legalLinks());

  void whoami().then((reply) => {
    if (reply === null) {
      who.textContent = "Not signed in through the cloud here, so there is nothing to sign out of.";
      out.hidden = true;
      return;
    }
    who.textContent = `Signed in as ${labelOf(reply)}.`;
    erase.hidden = reply.owner;
  });

  out.addEventListener("click", () => {
    out.disabled = true;
    out.textContent = "syncing…";
    void push()
      .then(
        () =>
          openConfirm(
            "Sign out of this device?",
            "Everything on this device is synced to your account. This device's copy is removed, " +
              "and comes back when you sign in again.",
            "sign out",
            () => void eraseAndSignOut().catch((cause: Error) => say(cause.message, true)),
            "normal",
          ),
        () =>
          openConfirm(
            "Sign out of this device?",
            "This device couldn't reach your account just now, so its latest grades and cards " +
              "may not be saved. Signing out removes them from this device.",
            "sign out and lose them",
            () => void eraseAndSignOut().catch((cause: Error) => say(cause.message, true)),
          ),
      )
      .finally(() => {
        out.disabled = false;
        out.textContent = "sign out";
      });
  });
  return wrap;
}
