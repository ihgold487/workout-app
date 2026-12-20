const CARDIO_DOMAIN = "cardio";

// Companion mode is intentionally not a variant of the full normalized sync.
// Keep this allow-list tiny and explicit so a future caller cannot accidentally
// queue any of the full app's data domains from the dedicated cardio device.
export function getCardioCompanionSyncDomains(domains = []) {
  return [...new Set(domains)].filter((domain) => domain === CARDIO_DOMAIN);
}
