// The sky behind the tools' pictures: morning, afternoon or night. Auto follows
// the device's clock, and uses the warm morning sky again around sunset.

export type Sky = "morning" | "afternoon" | "night";
export type SkyChoice = Sky | "auto";

export const SKY_CHOICES: readonly SkyChoice[] = ["auto", "morning", "afternoon", "night"];

/**
 * The sky for an hour of the day (0–23, local time): morning from 5 to 11,
 * afternoon from 11 to 18, the morning colors again for dusk from 18 to 20,
 * and night from 20 to 5.
 */
export function skyForHour(hour: number): Sky {
  if (hour >= 5 && hour < 11) return "morning";
  if (hour >= 11 && hour < 18) return "afternoon";
  if (hour >= 18 && hour < 20) return "morning";
  return "night";
}

/** The sky to show for a choice: the choice itself, or the clock's for Auto. */
export function resolveSky(choice: SkyChoice, now: Date): Sky {
  return choice === "auto" ? skyForHour(now.getHours()) : choice;
}

/** A stored value as a choice; anything unknown is Auto. */
export function asSkyChoice(v: unknown): SkyChoice {
  return SKY_CHOICES.includes(v as SkyChoice) ? (v as SkyChoice) : "auto";
}
