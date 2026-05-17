export interface ChannelState {
  processedEventIds: string[];
  maxProcessedEvents: number;
  lastInputHash?: string;
  updatedAtMs?: number;
}

export interface ChannelStateStore {
  load(): Promise<ChannelState>;
  save(state: ChannelState): Promise<void>;
}

export function defaultState(): ChannelState {
  return { processedEventIds: [], maxProcessedEvents: 200 };
}

