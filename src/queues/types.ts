export interface BackgroundJob<T> {
  id?: string;
  data: T;
  attemptsMade: number;
  opts: { attempts?: number };
  updateProgress(progress: number): Promise<void>;
  checkpoint?: Record<string, any>;
  saveCheckpoint?: (checkpoint: Record<string, any>) => Promise<void>;
  shouldYield?: () => boolean;
}

export class ContinueJob extends Error {
  constructor() { super('Continue job in another invocation'); this.name = 'ContinueJob'; }
}

export function yieldIfNeeded(job: BackgroundJob<unknown>) {
  if (job.shouldYield?.()) throw new ContinueJob();
}
