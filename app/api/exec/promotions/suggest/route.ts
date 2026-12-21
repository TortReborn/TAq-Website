import { NextRequest, NextResponse } from 'next/server';
import { requireExecSession, isNarwhalRank } from '@/lib/exec-auth';
import { getPool } from '@/lib/db';
import { RANK_HIERARCHY, PROMO_VISIBILITY_RANK_THRESHOLD_IDX } from '@/lib/rank-constants';
import { loadPromotionTargets, promotionTarget, suggestedPromotionRank } from '@/lib/promotion-targets';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  const session = await requireExecSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { uuid, currentRank, rankSteps = 1, reason } = await request.json();

    if (typeof uuid !== 'string' || typeof currentRank !== 'string') {
      return NextResponse.json({ error: 'Missing required fields' }, { status: 400 });
    }
    if (rankSteps !== 1 && rankSteps !== 2) {
      return NextResponse.json({ error: 'Choose a single or double promotion' }, { status: 400 });
    }

    const trimmedReason = typeof reason === 'string' ? reason.trim() : null;
    if (trimmedReason && trimmedReason.length > 50) {
      return NextResponse.json({ error: 'Reason must be 50 characters or less' }, { status: 400 });
    }

    const pool = getPool();
    const target = promotionTarget(await loadPromotionTargets(pool, [uuid]), uuid);
    if (!target?.inGuild || target.rank !== currentRank) {
      return NextResponse.json({ error: 'Player left the guild or changed rank. Refresh and try again' }, { status: 409 });
    }

    const newRank = suggestedPromotionRank(currentRank, rankSteps);
    if (!newRank) {
      return NextResponse.json({ error: 'No promotion of that size for this rank' }, { status: 400 });
    }
    const targetRankIdx = RANK_HIERARCHY.indexOf(currentRank);
    const userRankIdx = RANK_HIERARCHY.indexOf(session.rank.includes('Hydra') ? 'Hydra' : session.rank);
    if (targetRankIdx >= userRankIdx) {
      return NextResponse.json({ error: 'You can only suggest members below your rank' }, { status: 403 });
    }
    if (targetRankIdx >= PROMO_VISIBILITY_RANK_THRESHOLD_IDX && !isNarwhalRank(session.rank)) {
      return NextResponse.json({ error: 'Only Narwhal+ can suggest promotions for this rank' }, { status: 403 });
    }

    const result = await pool.query(
      `INSERT INTO promo_suggestions (uuid, ign, current_rank, suggested_by_discord_id, suggested_by_ign, reason, rank_steps)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (uuid) DO UPDATE SET
         ign = EXCLUDED.ign, current_rank = EXCLUDED.current_rank,
         suggested_by_discord_id = EXCLUDED.suggested_by_discord_id, suggested_by_ign = EXCLUDED.suggested_by_ign,
         reason = EXCLUDED.reason, rank_steps = EXCLUDED.rank_steps, created_at = NOW()
       WHERE promo_suggestions.current_rank <> EXCLUDED.current_rank
          OR promo_suggestions.rank_steps < EXCLUDED.rank_steps`,
      [uuid, target.ign, currentRank, session.discord_id, session.ign, trimmedReason || null, rankSteps]
    );
    if (result.rowCount === 0) {
      return NextResponse.json({ error: 'This player already has a suggestion' }, { status: 409 });
    }

    return NextResponse.json({ success: true, newRank });
  } catch (error) {
    console.error('Promo suggestion error:', error);
    return NextResponse.json({ error: 'Failed to add suggestion' }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  const session = await requireExecSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id');

    if (!id) {
      return NextResponse.json({ error: 'Missing suggestion id' }, { status: 400 });
    }

    const pool = getPool();
    const result = await pool.query(
      `DELETE FROM promo_suggestions WHERE id = $1`,
      [id]
    );

    if (result.rowCount === 0) {
      return NextResponse.json({ error: 'Suggestion not found' }, { status: 404 });
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Remove suggestion error:', error);
    return NextResponse.json({ error: 'Failed to remove suggestion' }, { status: 500 });
  }
}
