// The small pg surface used here. Replace with @types/pg when registry access is available.
declare module 'pg' {
  export interface QueryResultRow { [column: string]: unknown }
  export interface PoolClient {
    query<T = QueryResultRow>(sql: string, values?: unknown[]): Promise<{ rows: T[]; rowCount: number | null }>;
    release(): void;
  }
  export class Pool {
    constructor(options: { connectionString?: string; max?: number; connectionTimeoutMillis?: number; statement_timeout?: number; idleTimeoutMillis?: number; ssl?: boolean | object });
    query<T = QueryResultRow>(sql: string, values?: unknown[]): Promise<{ rows: T[]; rowCount: number | null }>;
    connect(): Promise<PoolClient>;
    end(): Promise<void>;
    on(event: 'error', listener: () => void): void;
  }
}
