import { TEAM_NAME } from "../data";
import { logoUrl } from "../assets";

/** Aktif route'a göre üst menüyü çizer. route örn: "", "maclar", "haberler". */
export function renderNavbar(route: string): string {
  const is = (r: string) => (route === r ? " active" : "");
  return /* html */ `
    <nav class="navbar" id="navbar">
      <a class="navbar__brand" href="#/">
        <img src="${logoUrl}" alt="${TEAM_NAME} logo" />
        <span>CFC</span>
      </a>
      <ul class="navbar__links" id="navLinks">
        <li><a href="#/" class="${is("")}">Ana Sayfa</a></li>
        <li><a href="#/haberler" class="${is("haberler")}">Haberler</a></li>
        <li><a href="#/editler" class="${is("editler")}">Editler</a></li>
        <li><a href="#/maclar" class="${is("maclar")}">Maçlar</a></li>
        <li><a href="#/sohbet" class="${is("sohbet")}">Sohbet</a></li>
      </ul>
      <a class="navbar__cta" href="#/maclar">Maçlar</a>
      <button class="navbar__burger" id="navBurger" aria-label="Menü" aria-expanded="false">
        <span></span><span></span><span></span>
      </button>
    </nav>
  `;
}
