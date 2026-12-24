export const ENGINE_VERSION = "0.1.0" as const;

export function getEngineStatus(): { name: string; version: string } {
  return {
    name: "@dueflow/engine",
    version: ENGINE_VERSION,
  };
}
