export interface CandidateScore {
  name: string;
  email?: string;
  score: number; // 0..100
  notes?: string;
}

export interface JobResult {
  jobId: string;
  title: string;
  candidates: CandidateScore[];
  createdAt: string;
}