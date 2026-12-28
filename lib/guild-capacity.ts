import type { Pool, PoolClient } from 'pg';
import { countPendingJoins } from './pending-joins';

export const GUILD_MEMBER_CAP = 150;

export interface GuildSlots {
  /** Everyone on the roster. Guild-owned accounts take up a slot like anyone else. */
  rosterCount: number;
  pendingJoins: number;
  /** Negative when more people were accepted than fit. */
  openSlots: number;
}

export async function guildSlots(db: Pool | PoolClient): Promise<GuildSlots> {
  const roster = await db.query('SELECT COUNT(*)::int AS count FROM guild_roster');
  const rosterCount: number = roster.rows[0]?.count ?? 0;
  const pendingJoins = await countPendingJoins(db);
  return { rosterCount, pendingJoins, openSlots: GUILD_MEMBER_CAP - rosterCount - pendingJoins };
}

/**
 * Serialises guild accepts until the transaction ends, so two people cannot
 * both take the last slot. The bot's /app accept uses the same key.
 */
export async function lockGuildAccepts(client: PoolClient): Promise<void> {
  await client.query(`SELECT pg_advisory_xact_lock(hashtext('guild-accepts'))`);
}

/** An applicant who is already in the guild needs no slot. */
export async function applicantOnRoster(client: PoolClient, applicationId: number): Promise<boolean> {
  const result = await client.query(
    `SELECT 1 FROM applications a
      WHERE a.id = $1 AND EXISTS (
        SELECT 1 FROM guild_roster r
         WHERE r.uuid IN (SELECT dl.uuid FROM discord_links dl WHERE dl.discord_id = CAST(a.discord_id AS BIGINT))
            OR lower(r.ign) = lower(trim(a.answers->>'ign')))`,
    [applicationId]
  );
  return (result.rowCount ?? 0) > 0;
}
