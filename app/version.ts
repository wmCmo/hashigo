declare const __APP_VERSION__: string;
declare const __APP_BUILD__: string;
declare const __APP_LAST_FIX__: string | null;

export const APP_VERSION = typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "dev";
export const APP_BUILD = typeof __APP_BUILD__ === "string" ? __APP_BUILD__ : "";
/** The local date of the last commit that fixed the app (gate 1), or null. */
export const APP_LAST_FIX = typeof __APP_LAST_FIX__ === "string" ? __APP_LAST_FIX__ : null;

export function versionLabel(): string {
  return `v${APP_VERSION}${APP_BUILD === "" ? "" : ` · ${APP_BUILD}`}`;
}
