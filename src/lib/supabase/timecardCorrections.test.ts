import { describe, it, expect } from "vitest";
import { correctionMealRequired, isShortScheduleForMeal, validateCorrectionTimes, validateCorrectionSelection } from "./timecardCorrections";

const MEAL_ERR = "This shift is over 6 hours, so Corrected Meal Start and Corrected Meal End are both required.";
const sixOhOne = { checkIn: "08:00:47", checkOut: "14:01:51", mealStart: "", mealEnd: "" };

describe("6-hour meal rule on a time correction", () => {
  it("exactly 6 hours never needs a meal", () => {
    expect(correctionMealRequired(360)).toBe(false);
    expect(validateCorrectionTimes({ checkIn: "08:00:00", checkOut: "14:00:00", mealStart: "", mealEnd: "" })).toBeNull();
  });

  it("over 6 hours needs a meal when the schedule is longer or not set", () => {
    expect(correctionMealRequired(361)).toBe(true);
    expect(correctionMealRequired(361, null)).toBe(true);
    expect(correctionMealRequired(361, 8.5)).toBe(true);
    expect(validateCorrectionTimes({ ...sixOhOne, scheduledShiftHours: 8.5 })).toBe(MEAL_ERR);
    expect(validateCorrectionTimes(sixOhOne)).toBe(MEAL_ERR);
  });

  it("someone scheduled for 6 hours or less can go a little over without a meal", () => {
    expect(isShortScheduleForMeal(6)).toBe(true);
    expect(isShortScheduleForMeal(5.5)).toBe(true);
    expect(isShortScheduleForMeal(6.5)).toBe(false);
    expect(isShortScheduleForMeal(0)).toBe(false);
    expect(isShortScheduleForMeal(null)).toBe(false);
    expect(correctionMealRequired(361, 6)).toBe(false);
    expect(validateCorrectionTimes({ ...sixOhOne, scheduledShiftHours: 6 })).toBeNull();
    // Ticking only Clock In and Clock Out is enough — no "Tick Meal Out" message.
    const fix = { checkIn: true, checkOut: true, mealStart: false, mealEnd: false };
    expect(validateCorrectionSelection(fix, { ...sixOhOne, scheduledShiftHours: 6 })).toBeNull();
    expect(validateCorrectionSelection(fix, { ...sixOhOne, scheduledShiftHours: 8 })).toBe("Your timecard has no Meal Out for that day. Tick Meal Out and enter it.");
  });

  it("a meal they did enter is still checked", () => {
    expect(validateCorrectionTimes({ ...sixOhOne, mealStart: "12:00:00", mealEnd: "", scheduledShiftHours: 6 })).toBe("Enter both Corrected Meal Start and Corrected Meal End, or leave both blank.");
    expect(validateCorrectionTimes({ ...sixOhOne, mealStart: "12:00:00", mealEnd: "12:30:00", scheduledShiftHours: 6 })).toBeNull();
  });
});
