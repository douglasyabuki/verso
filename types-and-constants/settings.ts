export const settingsPanels = [
  { id: "account", label: "Account" },
  { id: "appearance", label: "Appearance" },
  { id: "data", label: "Data" },
  { id: "defaults", label: "Resume defaults" },
  { id: "languages", label: "Content languages" },
  { id: "ai", label: "AI" },
  { id: "releases", label: "Public PDFs" },
] as const;

export type SettingsPanel = (typeof settingsPanels)[number]["id"];

export type DevicePreferences = {
  /** Live PDF preview: editors update as you edit, other views after each Save.
   * Off means every view waits for Update preview. On by default. */
  livePreview: boolean;
};

export const devicePreferenceDefaults: DevicePreferences = {
  livePreview: true,
};

export const compilerTimeouts = {
  initializationTimeoutMs: 120_000,
  compilationTimeoutMs: 30_000,
} as const;
