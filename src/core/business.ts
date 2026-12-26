/*
 * Simulateur de rentabilité : une multiplication d'hypothèses que l'exploitant règle lui-même.
 * Ce n'est ni une étude de marché ni une promesse : les valeurs de départ sont des ordres de grandeur à remplacer.
 */

export interface BusinessInput {
  /** Places du parc (baigneurs en même temps). */
  capacity: number;
  /** Jours d'ouverture par saison, heures par jour (une session = 1 h). */
  days: number;
  hours: number;
  /** Prix du billet HT pour une heure (€). */
  ticket: number;
  /** Remplissage moyen sur la saison (0 à 1). */
  fill: number;
}
export interface BusinessCosts {
  /** Investissement HT (€). */
  investment: number;
  /** Personnes présentes pendant l'ouverture (surveillance et accueil). */
  staff: number;
  /** Coût horaire chargé par personne (€). */
  hourly: number;
  /** Entretien et assurance : part de l'investissement par an (0 à 1). */
  upkeep: number;
  /** Autres charges (billetterie, communication, redevance) : part des recettes (0 à 1). */
  other: number;
}

export const DEFAULT_BUSINESS: Omit<BusinessInput, 'capacity'> = { days: 75, hours: 6, ticket: 12, fill: 0.35 };
export const DEFAULT_COSTS: Omit<BusinessCosts, 'investment' | 'staff'> = { hourly: 20, upkeep: 0.06, other: 0.12 };

export function revenue(i: BusinessInput) {
  const visitors = Math.round(i.capacity * i.fill * i.hours * i.days);
  return { visitors, perDay: Math.round(visitors / Math.max(1, i.days)), revenue: Math.round(visitors * i.ticket) };
}

export function profitability(i: BusinessInput, c: BusinessCosts) {
  const r = revenue(i);
  const staff = Math.round(c.staff * c.hourly * i.hours * i.days);
  const upkeep = Math.round(c.investment * c.upkeep);
  const other = Math.round(r.revenue * c.other);
  const margin = r.revenue - staff - upkeep - other;
  /** Saisons nécessaires pour rembourser l'investissement (null si la saison ne dégage pas de marge). */
  const payback = margin > 0 ? c.investment / margin : null;
  // remplissage à partir duquel la saison couvre ses charges
  const full = i.capacity * i.hours * i.days * i.ticket * (1 - c.other);
  const breakEven = full > 0 ? (staff + upkeep) / full : null;
  return { ...r, staff, upkeep, other, margin, payback, breakEven };
}
