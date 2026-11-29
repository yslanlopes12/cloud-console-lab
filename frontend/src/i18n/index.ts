import i18next from "i18next";
import { initReactI18next } from "react-i18next";
import en from "./locales/en-US.json";
import pt from "./locales/pt-BR.json";

export function preference(key: string) {
  try { return localStorage.getItem("sbg." + key); } catch { return null; }
}

export function storePreference(key: string, value: string) {
  try { localStorage.setItem("sbg." + key, value); } catch { /* preferences are optional */ }
}

export const i18n = i18next.createInstance();
await i18n.use(initReactI18next).init({
  resources: { "en-US": { translation: en }, "pt-BR": { translation: pt } },
  lng: preference("language") === "pt-BR" ? "pt-BR" : "en-US",
  fallbackLng: "en-US",
  interpolation: { escapeValue: false },
});
