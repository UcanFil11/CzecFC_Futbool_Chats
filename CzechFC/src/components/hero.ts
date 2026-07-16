import { TEAM_NAME, TEAM_SLOGAN } from "../data";
import { logoUrl } from "../assets";

export function renderHero(): string {
  return /* html */ `
    <header class="hero" id="anasayfa">
      <div class="hero__logo reveal">
        <img src="${logoUrl}" alt="${TEAM_NAME} logo" />
      </div>
      <div class="hero__intro">
        <h1 class="hero__title reveal" data-delay="1">${TEAM_NAME}</h1>
        <p class="hero__slogan reveal" data-delay="2">${TEAM_SLOGAN}</p>
      </div>
      <a class="hero__scroll" href="#guncel" aria-label="Aşağı kaydır">
        <span>Kaydır</span>
        <span class="arrow"></span>
      </a>
    </header>
  `;
}
