export interface Scenario {
  id: string;
  prompt: string;
  mustInclude: string[];
}

export interface Blueprint {
  name: string;
  purpose: string;
  outputs: string;
  scenarios: Scenario[];
}

export interface CompleteOptions {
  system?: string;
}

export interface Provider {
  id: string;
  complete(prompt: string, options?: CompleteOptions): Promise<string>;
}

export interface Review {
  reviewer: string;
  score: number;
  problems: string[];
  fixes: string[];
}

export interface ScenarioRun {
  scenarioId: string;
  output: string;
  missing: string[];
}

export interface Round {
  round: number;
  skill: string;
  lint: string[];
  runs: ScenarioRun[];
  reviews: Review[];
  minScore: number;
  meanScore: number;
  passed: boolean;
}

export interface ForgeResult {
  name: string;
  passed: boolean;
  bestRound: number;
  rounds: Round[];
  best: Round;
}

export interface Team {
  author: Provider;
  coauthor: Provider;
  reviewers: Provider[];
  local: Provider;
}

export interface ForgeSettings {
  threshold: number;
  maxRounds: number;
  patience: number;
  styleExample: string;
}
