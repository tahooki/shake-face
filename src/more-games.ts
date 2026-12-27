// Source: tahooki/scripts/game-ui/more-games.ts. Bundle a local copy with each game.
type Placement = "pause" | "result" | "capture" | "share";
type Track = (event: string, fields: Record<string, string>) => void;

const css = `
a.tahooki-games {
  display: flex;
  position: relative;
  align-items: center;
  justify-content: center;
  gap: 8px;
  width: max-content;
  min-height: 44px;
  box-sizing: border-box;
  margin: 14px auto 2px;
  padding: 6px 14px;
  border-radius: 30px;
  background: #fff9de;
  color: #281d3d;
  border: 2px solid #281d3d;
  box-shadow: inset 0 -3px #ffda92, 0 2px #281d3d;
  font: 750 15px/1.3 system-ui, "Apple SD Gothic Neo", sans-serif;
  letter-spacing: -0.025em;
  text-decoration: none;
  text-shadow: none;
  white-space: nowrap;
  pointer-events: auto;
  touch-action: manipulation;
}
a.tahooki-games svg { width: 26px; height: 24px; fill: none; stroke: currentColor; }
a.tahooki-games svg:last-child { width: 16px; height: 16px; }
a.tahooki-games:hover { background: #ffe493; }
a.tahooki-games:active { transform: translateY(2px); }
a.tahooki-games:focus-visible { outline: 3px solid #008df0; outline-offset: 3px; }
`;

// Some games reuse one panel for pause and results. Read its state at click time.
export function moreGamesLink(
  track: Track,
  placement: Placement | (() => Placement),
  language = document.documentElement.lang === "en" && !navigator.language.startsWith("ko") ? "en" : "ko",
) {
  if (!document.getElementById("tahooki-games-style")) {
    const style = document.createElement("style");
    style.id = "tahooki-games-style";
    style.textContent = css;
    document.head.append(style);
  }

  const link = document.createElement("a");
  link.className = "tahooki-games";
  link.href = "https://tahooki.com/games/";
  link.target = "_blank";
  link.rel = "noopener";
  const english = language === "en";
  const label = english ? "More by tahooki" : "tahooki의 다른 게임";
  link.lang = language;
  link.setAttribute("aria-label", label + (english ? " (new tab)" : " (새 탭)"));
  link.innerHTML = `
    <svg viewBox="0 0 32 28" stroke-width="2.2" stroke-linecap="round" aria-hidden="true">
      <g transform="rotate(-9 16 14)">
        <path fill="#ffd238" d="M2 19 4 10Q5 4 11 5L16 6 21 5Q27 4 28 10L30 19C31 25 25 25 22 21L20 19H12L10 21C7 25 1 25 2 19Z"/>
        <path d="M7 12h6m-3-3v6"/>
        <circle fill="#fc6851" stroke-width="1.6" cx="24" cy="10" r="1.8"/>
        <circle fill="#49d0bc" stroke-width="1.6" cx="20" cy="14" r="1.8"/>
      </g>
    </svg>
    ${label}
    <svg viewBox="0 0 16 16" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M3 13 13 3H4m9 0v9"/>
    </svg>`;

  // The games also bind throws, retries and resume to the whole screen.
  link.addEventListener("pointerdown", (event) => event.stopPropagation());
  link.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") event.stopPropagation();
  });
  const report = () => track("select_content", {
    content_type: "game_list",
    content_id: "games",
    placement: typeof placement === "function" ? placement() : placement,
  });
  link.addEventListener("click", report);
  link.addEventListener("auxclick", (event) => {
    if (event.button === 1) report();
  });
  return link;
}
