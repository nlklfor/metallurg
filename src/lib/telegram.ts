// Telegram Mini App: the bot's [ OPEN_ARCHIVE ] menu button opens the site
// inside Telegram. No Telegram script is loaded (the CSP allows none); the
// few calls go through Telegram's own event bridge:
// https://core.telegram.org/api/web-events
// Telegram adds #tgWebAppVersion=…&tgWebAppData=… to the URL it opens.

type TgEvent =
  | "web_app_ready"
  | "web_app_expand"
  | "web_app_set_header_color"
  | "web_app_set_background_color";

interface TgWindow extends Window {
  TelegramWebviewProxy?: { postEvent: (type: string, data: string) => void };
}

const SESSION_KEY = "mtl-telegram-mini-app";

function post(eventType: TgEvent, eventData: Record<string, string> = {}) {
  const w = window as TgWindow;
  if (w.TelegramWebviewProxy?.postEvent) {
    // iOS / Android / desktop apps
    w.TelegramWebviewProxy.postEvent(eventType, JSON.stringify(eventData));
  } else if (window.parent !== window) {
    // Telegram Web (iframe)
    window.parent.postMessage(JSON.stringify({ eventType, eventData }), "https://web.telegram.org");
  }
}

export function isTelegramMiniApp(): boolean {
  try {
    return sessionStorage.getItem(SESSION_KEY) === "1";
  } catch {
    return false;
  }
}

/** Call once at startup. Does nothing outside Telegram. */
export function initTelegramMiniApp(): void {
  const launched = window.location.hash.includes("tgWebAppVersion");
  if (!launched && !isTelegramMiniApp()) return;
  try {
    sessionStorage.setItem(SESSION_KEY, "1");
  } catch {
    // private mode: only this page load knows
  }
  if (launched) {
    // The launch data isn't used; keep it out of the address bar and links.
    window.history.replaceState(
      window.history.state,
      "",
      window.location.pathname + window.location.search
    );
  }
  post("web_app_ready");
  post("web_app_expand");
  post("web_app_set_header_color", { color: "#000000" });
  post("web_app_set_background_color", { color: "#000000" });
}
