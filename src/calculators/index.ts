import { aboutCalculator } from "./about";
import { antennaLengthCalculator } from "./antennaLength";
import { coaxLossCalculator } from "./coaxLoss";
import { cositeCalculator } from "./cosite";
import { converterCalculator } from "./converter";
import { coverageCalculator } from "./coverage";
import { cotmCalculator } from "./cotm";
import { ipNetworksCalculator } from "./ipNetworks";
import { hfPlannerCalculator } from "./hfPlanner";
import { linkBudgetCalculator } from "./linkBudget";
import { meshCalculator } from "./mesh";
import { planCalculator } from "./plan";
import { powerPlanCalculator } from "./powerPlan";
import { readyCheckCalculator } from "./readyCheck";
import { troubleshootCalculator } from "./troubleshoot";
import { satLinkCalculator } from "./satLink";
import { satPointingCalculator } from "./satPointing";
import { settingsCalculator } from "./settings";

export interface Calculator {
  /** URL hash and tab id. */
  id: string;
  /** Older hashes that should still open this calculator. */
  aliases?: string[];
  title: string;
  /** Tab label on phones, where the full titles don't fit on one row. */
  shortTitle?: string;
  /** False for pages opened from the top bar instead of the tab row (Settings). */
  inTabBar?: boolean;
  render(): HTMLElement;
}

export const calculators: Calculator[] = [
  planCalculator,
  hfPlannerCalculator,
  linkBudgetCalculator,
  coverageCalculator,
  meshCalculator,
  cotmCalculator,
  satLinkCalculator,
  satPointingCalculator,
  antennaLengthCalculator,
  coaxLossCalculator,
  powerPlanCalculator,
  cositeCalculator,
  ipNetworksCalculator,
  converterCalculator,
  troubleshootCalculator,
  readyCheckCalculator,
  settingsCalculator,
  aboutCalculator,
];
