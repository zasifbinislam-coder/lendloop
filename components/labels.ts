export const CATEGORIES = ["power-tools", "garden", "kitchen", "camping", "other"] as const;
export const CONDITIONS = ["new", "good", "worn"] as const;
export const label = (value: string) => value.replace("-", " ").replace(/^./, (c) => c.toUpperCase());
