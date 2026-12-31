"use strict";

const TEXT = {
  en: {
    title: "Can’t reach Resonate",
    detail: "Check your internet connection. If it’s fine, Resonate may be down for a moment. We keep trying, and it will open by itself.",
    retry: "Try again",
    trying: "Trying…",
  },
  fr: {
    title: "Resonate est injoignable",
    detail: "Vérifiez votre connexion internet. Si elle fonctionne, Resonate est peut-être indisponible un instant. Nous réessayons, et l’application s’ouvrira toute seule.",
    retry: "Réessayer",
    trying: "Nouvel essai…",
  },
};

const language = navigator.language.toLowerCase().startsWith("fr") ? "fr" : "en";
const text = TEXT[language];
const button = document.getElementById("retry");

document.documentElement.lang = language;
button.textContent = text.retry;

function show(state) {
  document.body.dataset.state = state;
  if (state === "unreachable") {
    document.body.dataset.tried = "";
    document.getElementById("title").textContent = text.title;
    document.getElementById("detail").textContent = text.detail;
  }
  button.textContent = state === "connecting" ? text.trying : text.retry;
}

button.addEventListener("click", () => window.resonateStart.retry());
window.resonateStart.onState(show);
window.resonateStart.getState().then(show);
