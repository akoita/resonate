const KEY_STORAGE = "resonate.embedded.privateKey";

export function clearEmbeddedAccount() {
  if (typeof window === "undefined") {
    return;
  }
  localStorage.removeItem(KEY_STORAGE);
}
