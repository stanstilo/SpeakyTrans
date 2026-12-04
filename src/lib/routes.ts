export const APP_PATHS = {
  Auth: "/auth",
  Studio: "/studio",
  "My videos": "/videos",
  Export: "/export",
  Templates: "/templates",
  Help: "/help",
  Settings: "/settings",
} as const;

export type AppView = keyof typeof APP_PATHS;

export function getAppView(pathname: string): AppView | null {
  const normalizedPath = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  return (Object.keys(APP_PATHS) as AppView[]).find((view) => APP_PATHS[view] === normalizedPath) ?? null;
}
