export const CATEGORY_OPTIONS = [
  'Software Engineering',
  'Data Engineering & AI',
  'DevOps & Infrastructure',
  'Product Design',
  'Quality Assurance',
  'Operations',
  'Marketing & Content',
  'Finance & Compliance',
] as const;

export const DEFAULT_CATEGORY = 'Software Engineering';

export const RISK_LABELS: Record<string, string> = {
  low: 'Low risk',
  moderate: 'Moderate risk',
  high: 'High risk',
  critical: 'Critical risk',
};
