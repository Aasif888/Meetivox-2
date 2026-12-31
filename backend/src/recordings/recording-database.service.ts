/// <reference path="./pg.d.ts" />
import { Injectable, NotFoundException, OnModuleDestroy, ServiceUnavailableException } from '@nestjs/common';
import { Pool, PoolClient } from 'pg';
import type { Meeting } from '../meetings/meeting-types';
import { databaseConnection, databasePoolMax } from './database-connection';

@Injectable()
export class RecordingDatabase implements OnModuleDestroy {
  private pool?: Pool;
  get configured() { return Boolean(process.env.DATABASE_URL); }
  private getPool() {
    if (!this.configured) throw new ServiceUnavailableException('Recording storage is not connected yet. Ask the workspace owner to complete setup.');
    if (!this.pool) {
      const { unverifiedDevelopmentTls, ...connection } = databaseConnection();
      if (unverifiedDevelopmentTls) console.warn('Development database TLS is not certificate-verified. Configure DATABASE_SSL_CA_FILE before deployment.');
      this.pool = new Pool({
        ...connection,
        max: databasePoolMax(),
        connectionTimeoutMillis: 10000,
        statement_timeout: 15000,
        idleTimeoutMillis: 30000,
      });
      this.pool.on('error', () => { /* Failed idle connections are discarded by pg; requests report a safe 503. */ });
    }
    return this.pool;
  }
  async query<T>(sql: string, values: unknown[] = []): Promise<T[]> {
    try { return (await this.getPool().query<T>(sql, values)).rows; }
    catch (cause) { throw new ServiceUnavailableException('Recording data is temporarily unavailable. Please retry shortly.', { cause }); }
  }
  async transaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    let client: PoolClient;
    try { client = await this.getPool().connect(); }
    catch (cause) { throw new ServiceUnavailableException('Recording database is unavailable.', { cause }); }
    try {
      await client.query('BEGIN');
      const result = await work(client);
      await client.query('COMMIT');
      return result;
    } catch (error) { await client.query('ROLLBACK'); throw error; }
    finally { client.release(); }
  }
  // All ordinary meeting entry points use these scoped lookups, including locks.
  async findMeetingById(id: string, client?: PoolClient, lock = false): Promise<Meeting> {
    const sql = `SELECT * FROM "Meeting" WHERE id=$1 AND "meetingType"='MEETING'${lock ? ' FOR UPDATE' : ''}`;
    const rows = client ? (await client.query<Meeting>(sql,[id])).rows : await this.query<Meeting>(sql,[id]);
    if (!rows[0]) throw new NotFoundException('Meeting not found.');
    return rows[0];
  }
  async findMeetingByRoomName(name: string) { return (await this.query<Meeting>(`SELECT * FROM "Meeting" WHERE "roomName"=$1 AND "meetingType"='MEETING'`,[name]))[0]; }
  async findWebinarMeetingById(id: string) { return (await this.query<Meeting>(`SELECT * FROM "Meeting" WHERE id=$1 AND "meetingType"='WEBINAR'`,[id]))[0]; }
  // Internal webhook router only; never exposed as an attendee lookup.
  async findRoomOwnerByName(name: string) { return (await this.query<{id:string;meetingType:string}>(`SELECT id,"meetingType" FROM "Meeting" WHERE "roomName"=$1`,[name]))[0]; }
  async onModuleDestroy() { await this.pool?.end(); }
}
