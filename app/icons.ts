/// <reference types="vite/client" />

import arrowsLeftRight from "@phosphor-icons/core/assets/regular/arrows-left-right.svg?raw";
import calendarBlank from "@phosphor-icons/core/assets/regular/calendar-blank.svg?raw";
import clock from "@phosphor-icons/core/assets/regular/clock.svg?raw";
import repeatOnce from "@phosphor-icons/core/assets/regular/repeat-once.svg?raw";
import sparkle from "@phosphor-icons/core/assets/regular/sparkle.svg?raw";
import archive from "@phosphor-icons/core/assets/light/archive-light.svg?raw";
import arrowCounterClockwise from "@phosphor-icons/core/assets/light/arrow-counter-clockwise-light.svg?raw";
import arrowDown from "@phosphor-icons/core/assets/light/arrow-down-light.svg?raw";
import arrowLeft from "@phosphor-icons/core/assets/light/arrow-left-light.svg?raw";
import arrowUUpLeft from "@phosphor-icons/core/assets/light/arrow-u-up-left-light.svg?raw";
import arrowUp from "@phosphor-icons/core/assets/light/arrow-up-light.svg?raw";
import chatCircleText from "@phosphor-icons/core/assets/light/chat-circle-text-light.svg?raw";
import arrowsClockwise from "@phosphor-icons/core/assets/light/arrows-clockwise-light.svg?raw";
import arrowsOutCardinal from "@phosphor-icons/core/assets/light/arrows-out-cardinal-light.svg?raw";
import boxArrowUp from "@phosphor-icons/core/assets/light/box-arrow-up-light.svg?raw";
import caretDown from "@phosphor-icons/core/assets/light/caret-down-light.svg?raw";
import caretLeft from "@phosphor-icons/core/assets/light/caret-left-light.svg?raw";
import caretRight from "@phosphor-icons/core/assets/light/caret-right-light.svg?raw";
import caretUp from "@phosphor-icons/core/assets/light/caret-up-light.svg?raw";
import chartBar from "@phosphor-icons/core/assets/light/chart-bar-light.svg?raw";
import check from "@phosphor-icons/core/assets/light/check-light.svg?raw";
import cloudArrowDown from "@phosphor-icons/core/assets/light/cloud-arrow-down-light.svg?raw";
import cloudCheck from "@phosphor-icons/core/assets/light/cloud-check-light.svg?raw";
import cloudCheckFill from "@phosphor-icons/core/assets/fill/cloud-check-fill.svg?raw";
import cloudSlash from "@phosphor-icons/core/assets/light/cloud-slash-light.svg?raw";
import cloudWarning from "@phosphor-icons/core/assets/light/cloud-warning-light.svg?raw";
import cloudX from "@phosphor-icons/core/assets/fill/cloud-x-fill.svg?raw";
import copy from "@phosphor-icons/core/assets/light/copy-light.svg?raw";
import dotsThree from "@phosphor-icons/core/assets/regular/dots-three.svg?raw";
import downloadSimple from "@phosphor-icons/core/assets/light/download-simple-light.svg?raw";
import eye from "@phosphor-icons/core/assets/light/eye-light.svg?raw";
import folderOpen from "@phosphor-icons/core/assets/light/folder-open-light.svg?raw";
import folderPlus from "@phosphor-icons/core/assets/light/folder-plus-light.svg?raw";
import gauge from "@phosphor-icons/core/assets/light/gauge-light.svg?raw";
import gearSix from "@phosphor-icons/core/assets/light/gear-six-light.svg?raw";
import headphones from "@phosphor-icons/core/assets/light/headphones-light.svg?raw";
import list from "@phosphor-icons/core/assets/light/list-light.svg?raw";
import magnifyingGlass from "@phosphor-icons/core/assets/light/magnifying-glass-light.svg?raw";
import microphone from "@phosphor-icons/core/assets/light/microphone-light.svg?raw";
import microphoneFill from "@phosphor-icons/core/assets/fill/microphone-fill.svg?raw";
import pencilSimple from "@phosphor-icons/core/assets/light/pencil-simple-light.svg?raw";
import pencilSimpleLine from "@phosphor-icons/core/assets/light/pencil-simple-line-light.svg?raw";
import plus from "@phosphor-icons/core/assets/light/plus-light.svg?raw";
import play from "@phosphor-icons/core/assets/light/play-light.svg?raw";
import playFill from "@phosphor-icons/core/assets/fill/play-fill.svg?raw";
import pushPin from "@phosphor-icons/core/assets/light/push-pin-light.svg?raw";
import pushPinSlash from "@phosphor-icons/core/assets/light/push-pin-slash-light.svg?raw";
import repeat from "@phosphor-icons/core/assets/light/repeat-light.svg?raw";
import repeatFill from "@phosphor-icons/core/assets/fill/repeat-fill.svg?raw";
import speakerHigh from "@phosphor-icons/core/assets/light/speaker-high-light.svg?raw";
import speakerSlash from "@phosphor-icons/core/assets/light/speaker-slash-light.svg?raw";
import cards from "@phosphor-icons/core/assets/light/cards-light.svg?raw";
import stack from "@phosphor-icons/core/assets/light/stack-light.svg?raw";
import toggleLeft from "@phosphor-icons/core/assets/light/toggle-left-light.svg?raw";
import toggleRightFill from "@phosphor-icons/core/assets/fill/toggle-right-fill.svg?raw";
import trash from "@phosphor-icons/core/assets/light/trash-light.svg?raw";
import x from "@phosphor-icons/core/assets/light/x-light.svg?raw";

const ICONS = {
  archive,
  "arrows-left-right": arrowsLeftRight,
  "calendar-blank": calendarBlank,
  clock,
  "repeat-once": repeatOnce,
  sparkle,
  "arrow-counter-clockwise": arrowCounterClockwise,
  "arrow-down": arrowDown,
  "arrow-left": arrowLeft,
  "arrow-u-up-left": arrowUUpLeft,
  "arrow-up": arrowUp,
  "arrows-clockwise": arrowsClockwise,
  "arrows-out-cardinal": arrowsOutCardinal,
  "box-arrow-up": boxArrowUp,
  "caret-down": caretDown,
  "caret-left": caretLeft,
  "caret-right": caretRight,
  "caret-up": caretUp,
  "chart-bar": chartBar,
  check,
  "cloud-arrow-down": cloudArrowDown,
  "cloud-check": cloudCheck,
  "cloud-check-fill": cloudCheckFill,
  "cloud-slash": cloudSlash,
  "cloud-warning": cloudWarning,
  "cloud-x": cloudX,
  copy,
  "dots-three": dotsThree,
  "download-simple": downloadSimple,
  eye,
  "folder-open": folderOpen,
  "folder-plus": folderPlus,
  gauge,
  "chat-circle-text": chatCircleText,
  "gear-six": gearSix,
  headphones,
  list,
  "magnifying-glass": magnifyingGlass,
  microphone,
  "microphone-fill": microphoneFill,
  "pencil-simple": pencilSimple,
  "pencil-simple-line": pencilSimpleLine,
  play,
  plus,
  "play-fill": playFill,
  "push-pin": pushPin,
  "push-pin-slash": pushPinSlash,
  repeat,
  "repeat-fill": repeatFill,
  "speaker-high": speakerHigh,
  "speaker-slash": speakerSlash,
  cards,
  stack,
  "toggle-left": toggleLeft,
  "toggle-right-fill": toggleRightFill,
  trash,
  x,
} as const;

export type IconName = keyof typeof ICONS;

const OP_ICONS: Readonly<Record<string, IconName>> = {
  preview: "eye",
  edit: "pencil-simple",
  pin: "push-pin",
  unpin: "push-pin-slash",
  archive: "archive",
  unarchive: "box-arrow-up",
  duplicate: "copy",
  delete: "trash",
  "new card": "plus",
};

export function opIcon(label: string): IconName | null {
  return OP_ICONS[label] ?? null;
}

function isIconName(name: string): name is IconName {
  return Object.hasOwn(ICONS, name);
}

export function icon(name: IconName): HTMLSpanElement {
  const span = document.createElement("span");
  span.className = "ic";
  span.setAttribute("aria-hidden", "true");
  span.innerHTML = ICONS[name];
  return span;
}

export function setIcon(element: HTMLElement, name: IconName): void {
  element.replaceChildren(icon(name));
}

export function prependIcon(element: HTMLElement, name: IconName, on?: IconName): void {
  for (const old of element.querySelectorAll(":scope > .ic")) old.remove();
  const icons = [icon(name)];
  if (on !== undefined) {
    const filled = icon(on);
    filled.classList.add("ic-on");
    icons[0]!.classList.add("ic-off");
    icons.push(filled);
  }
  element.prepend(...icons);
  if ((element.textContent ?? "").trim() !== "") {
    for (const each of icons) each.classList.add("ic-lead");
  }
}

export function hydrateIcons(root: ParentNode = document): void {
  for (const element of root.querySelectorAll<HTMLElement>("[data-icon]")) {
    const name = element.dataset["icon"] ?? "";
    const on = element.dataset["iconOn"];
    if (!isIconName(name)) throw new Error(`unknown icon: ${name}`);
    if (on !== undefined && !isIconName(on)) throw new Error(`unknown icon: ${on}`);
    prependIcon(element, name, on);
  }
}
