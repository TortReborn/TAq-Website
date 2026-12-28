import { NextRequest, NextResponse } from 'next/server';
import type { PoolClient } from 'pg';
import { requireExecSession } from '@/lib/exec-auth';
import { getPool } from '@/lib/db';
import { GUILD_MEMBER_CAP, applicantOnRoster, guildSlots, lockGuildAccepts } from '@/lib/guild-capacity';

export const dynamic = 'force-dynamic';

// Allow up to 4MB for invite image uploads
export const maxDuration = 30;

const MAX_IMAGE_SIZE = 4 * 1024 * 1024; // 4MB in base64 chars (roughly 3MB binary)

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await requireExecSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { id } = await params;
  const applicationId = parseInt(id, 10);
  if (isNaN(applicationId)) {
    return NextResponse.json({ error: 'Invalid application ID' }, { status: 400 });
  }

  let body: any;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const { decision, inviteImage } = body;
  if (!decision || !['accepted', 'denied'].includes(decision)) {
    return NextResponse.json(
      { error: 'Invalid decision. Must be: accepted or denied' },
      { status: 400 }
    );
  }

  // Validate invite image if provided
  if (inviteImage) {
    if (typeof inviteImage !== 'string') {
      return NextResponse.json({ error: 'Invalid invite image format' }, { status: 400 });
    }
    if (inviteImage.length > MAX_IMAGE_SIZE) {
      return NextResponse.json({ error: 'Invite image too large (max ~3MB)' }, { status: 400 });
    }
  }

  let client: PoolClient | undefined;
  try {
    client = await getPool().connect();
    await client.query('BEGIN');
    if (decision === 'accepted') {
      await lockGuildAccepts(client);
      const app = await client.query(
        `SELECT application_type FROM applications WHERE id = $1 AND status = 'pending'`,
        [applicationId]
      );
      if (app.rows[0]?.application_type === 'guild' && !(await applicantOnRoster(client, applicationId))) {
        const { rosterCount, pendingJoins, openSlots } = await guildSlots(client);
        if (openSlots <= 0) {
          await client.query('ROLLBACK');
          return NextResponse.json(
            { error: `No open slot: ${rosterCount} members and ${pendingJoins} accepted but not joined, out of ${GUILD_MEMBER_CAP}. Free a slot first.` },
            { status: 409 }
          );
        }
      }
    }

    const result = await client.query(
      `UPDATE applications
       SET status = $1, reviewed_at = NOW(), reviewed_by = $2,
           invite_image = $3, bot_processed = FALSE
       WHERE id = $4 AND status = 'pending'
       RETURNING id, status, reviewed_at, reviewed_by`,
      [decision, session.ign, inviteImage || null, applicationId]
    );

    await client.query('COMMIT');

    if (result.rowCount === 0) {
      return NextResponse.json(
        { error: 'Application not found or already decided' },
        { status: 409 }
      );
    }

    const row = result.rows[0];
    return NextResponse.json({
      success: true,
      status: row.status,
      reviewedAt: row.reviewed_at,
      reviewedBy: row.reviewed_by,
    });
  } catch (error) {
    await client?.query('ROLLBACK').catch(() => {});
    console.error('Decision error:', error);
    return NextResponse.json(
      { error: 'Failed to submit decision' },
      { status: 500 }
    );
  } finally {
    client?.release();
  }
}
