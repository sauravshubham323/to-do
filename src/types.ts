export type Priority = 'low' | 'normal' | 'high';

export type Filter = 'all' | 'pending' | 'overdue' | 'done';

/** Top-level destinations in the app shell. */
export type View = 'overview' | 'tasks' | 'board' | 'calendar' | 'focus' | 'settings';

/** Saved task-list scopes shown in the sidebar. */
export type TaskScope = 'all' | 'today' | 'upcoming' | 'completed' | 'important';

/** Ordering options for the task list. */
export type SortKey = 'due' | 'priority' | 'created' | 'alpha';

export type RiskLevel = 'low' | 'moderate' | 'high' | 'critical';

export interface User {
  id: string;
  email: string;
  createdAt: number;
}

export type TeamRole = 'owner' | 'member';

export interface TeamMember {
  userId: string;
  email: string;
  role: TeamRole;
  joinedAt: number;
}

export interface Team {
  id: string;
  name: string;
  ownerId: string;
  createdAt: number;
  members: TeamMember[];
  invites: string[];
}

export interface Subtask {
  id: string;
  text: string;
  done: boolean;
}

export interface ProgressNote {
  id: string;
  text: string;
  createdAt: number;
  progress: number | null;
}

export interface Todo {
  id: string;
  userId: string;
  teamId: string;
  text: string;
  done: boolean;
  priority: Priority;
  category: string;
  dueDate: string;
  dueTime: string;
  createdAt: number;
  completedAt: number | null;
  subtasks: Subtask[];
  notes: ProgressNote[];
  progress: number | null;
  /** Starred tasks appear under "Important". */
  starred?: boolean;
  /** Only set on team tasks: the email of the member who created it. */
  createdByEmail?: string;
}

export interface NewTodo {
  text: string;
  dueDate: string;
  dueTime: string;
  priority: Priority;
  category: string;
  teamId?: string;
}

export interface MlDraft {
  text: string;
  priority: Priority;
  category: string;
  dueDate: string;
}

export interface PredictionFactor {
  feature: string;
  label: string;
  direction: 'increases' | 'reduces';
  impact_points: number;
  detail: string;
}

export interface DelayPrediction {
  delay_probability: number;
  risk_level: RiskLevel;
  prediction: number;
  explanation: string;
  factors: PredictionFactor[];
  threshold: number;
  model_name: string;
  model_version: string;
}

export interface UncertaintyRange {
  low: number;
  high: number;
  confidence: number;
  method: string;
}

export interface DurationPrediction {
  estimated_duration_days: number;
  uncertainty_range: UncertaintyRange;
  model_name: string;
  model_version: string;
}

export interface DeadlineRecommendation {
  recommended_deadline: string;
  estimated_duration_days: number;
  recommended_buffer_days: number;
  delay_probability: number;
  risk_level: RiskLevel;
  recommendation_reason: string;
  uncertainty_range: UncertaintyRange;
  model_version: string;
}

export interface TaskAnalysis {
  delay: DelayPrediction;
  duration: DurationPrediction;
  deadline: DeadlineRecommendation;
}

export interface ExistingPrediction {
  id: string;
  delay_probability: number;
  risk_level: RiskLevel;
  prediction: number;
  estimated_duration_days: number;
  uncertainty_range: UncertaintyRange;
  recommended_deadline: string;
  explanation: string;
}

export interface ExistingPredictions {
  predictions: ExistingPrediction[];
  model_version: string | null;
}
