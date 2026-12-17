export interface PlaceData {
  name: string;
  lat: number;
  lon: number;
  day: number;
  time: string;
  category: string;
  cost: number | null;
  currency: string;
  description: string;
}

export interface BudgetBreakdown {
  accommodation: number;
  food: number;
  activities: number;
  transport: number;
  miscellaneous: number;
}

export interface BudgetSummary {
  total_estimated: number;
  user_budget: number;
  currency: string;
  breakdown: BudgetBreakdown;
}

export interface PlanResult {
  itinerary: string;
  tool_calls?: string[];
  sources?: { tool: string; status: string }[];
  structured_data?: { places: PlaceData[]; budget_summary: BudgetSummary } | null;
  extraction_error?: string;
}
