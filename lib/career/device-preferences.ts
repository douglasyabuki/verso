import { z } from "zod";

import {
  compilerTimeouts,
  devicePreferenceDefaults,
  type DevicePreferences,
} from "@/types-and-constants/settings";

export const devicePreferencesSchema = z.strictObject({
  livePreview: z.boolean(),
});

// Version-1 records keep the choice under `automaticRefresh`, the key older builds read.
const storedDevicePreferencesSchema = z.strictObject({
  version: z.literal(1),
  values: z.object({
    automaticRefresh: z.boolean().default(devicePreferenceDefaults.livePreview),
  }),
});

/** Read a versioned browser preference record without writing defaults on load.
 * @param value Untrusted stored record.
 * @returns Valid preferences or a fresh copy of app defaults for invalid/unknown records.
 * @example readDevicePreferences({ version: 1, values: devicePreferenceDefaults })
 */
export function readDevicePreferences(value: unknown): DevicePreferences {
  const parsed = storedDevicePreferencesSchema.safeParse(value);
  return parsed.success
    ? { livePreview: parsed.data.values.automaticRefresh }
    : { ...devicePreferenceDefaults };
}

/** Encode the preview preference in the shape older builds can read.
 * @param preferences Current preview preference.
 * @returns Version-1 record with the legacy numeric fields set to defaults.
 * @example writeDevicePreferences({ livePreview: true })
 */
export function writeDevicePreferences(preferences: DevicePreferences) {
  return {
    version: 1,
    values: {
      ...compilerTimeouts,
      completedOperationDays: 30,
      completedOperationCount: 1000,
      automaticRefresh: preferences.livePreview,
    },
  };
}
