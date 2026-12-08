export const OPEN_MODAL_SELECTOR = [
  '[aria-modal="true"]:not([inert]):not([inert] *):not([data-state="closed"])',
  '[role="dialog"][data-state="open"]:not([inert]):not([inert] *)',
].join(", ");

export const OPEN_MODAL_UNFILTERED_SELECTOR =
  '[aria-modal="true"]:not([inert]), [role="dialog"][data-state="open"]';

export const OPEN_OVERLAY_SELECTOR =
  '[role="dialog"], [role="menu"], [role="listbox"]';

export const IMAGE_LIGHTBOX_CLOSE_BUTTON_SELECTOR =
  'button[aria-label="Close image preview"]';
