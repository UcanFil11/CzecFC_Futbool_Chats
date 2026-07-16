// Takım sabitleri.
// Çalışma anındaki veriler store.ts (API) üzerinden yönetilir.

import type { ContactInfo } from "./types";

export const TEAM_NAME = "CZECH FC";
export const TEAM_SLOGAN = "Profesyonel Futbolculuk";

export const contact: ContactInfo = {
  address: "Altın Vadi Stadı, Spor Cad. No:7, Prag",
  email: "iletisim@czechfc.com",
  phone: "+420 123 456 789",
  social: [
    { label: "Instagram", href: "#" },
    { label: "X / Twitter", href: "#" },
    { label: "YouTube", href: "#" },
  ],
};
