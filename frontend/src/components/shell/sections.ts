import {
  Book,
  Calendar,
  Carrot,
  House,
  List,
  Settings,
  type LucideIcon,
} from "lucide-react";

/** Somewhere the shell can take you. */
export interface Section {
  to: string;
  label: string;
  icon: LucideIcon;
}

const INGREDIENTS: Section = { to: "/ingredients", label: "Ingredients", icon: Carrot };

/** The sections of the app, in the board's order. */
export const SECTIONS: readonly Section[] = [
  { to: "/", label: "Home", icon: House },
  { to: "/plan", label: "Plan", icon: Calendar },
  { to: "/recipes", label: "Recipes", icon: Book },
  { to: "/groceries", label: "Groceries", icon: List },
  INGREDIENTS,
];

/** Apart from the sections, and always here: the plan's labels are managed on it, pricing or not. */
export const SETTINGS: Section = { to: "/settings", label: "Settings", icon: Settings };

/** The sections with a tab of their own on a phone, which has room for four beside More. */
export const TABS = SECTIONS.filter((section) => section !== INGREDIENTS);

/** What a phone keeps behind More. */
export const MORE: readonly Section[] = [INGREDIENTS, SETTINGS];
