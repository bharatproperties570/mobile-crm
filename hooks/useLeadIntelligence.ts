import { useMemo } from 'react';

export interface ServerLeadScore {
    score: number;
    color?: string;
    label?: string;
}

const PIPELINE_STEPS = [
    { key: 'Incoming', label: 'Incoming', prob: 15 },
    { key: 'Prospect', label: 'Prospect', prob: 35 },
    { key: 'Opportunity', label: 'Opportunity', prob: 60 },
    { key: 'Negotiation', label: 'Negotiation', prob: 85 },
    { key: 'Closed', label: 'Closed', prob: 100 },
];

function resolveStageRank(stageRaw: any): number {
    const s = String(stageRaw?.lookup_value || stageRaw || '').toLowerCase();
    if (!s) return 0;
    if (s.includes('closed') || s.includes('won') || s.includes('booked')) return 4;
    if (s.includes('negotiation') || s.includes('quote') || s.includes('offer')) return 3;
    if (s.includes('opportunity') || s.includes('visit') || s.includes('shortlist')) return 2;
    if (s.includes('prospect') || s.includes('contact') || s.includes('warm') || s.includes('qualified')) return 1;
    return 0;
}

export const useLeadIntelligence = (
    lead: any,
    activities: any[] = [],
    stageHistory: any[] = [],
    matchingDeals: any[] = [],
    serverScore: ServerLeadScore | null = null
) => {
    return useMemo(() => {
        if (!lead) return null;

        const score = Number(
            serverScore?.score ??
            lead.leadScore ??
            lead.intent_index ??
            lead.intentIndex ??
            0
        );
        const totalActs = Array.isArray(activities) ? activities.length : 0;
        const matchCount = Array.isArray(matchingDeals) ? matchingDeals.length : 0;
        const historyList = Array.isArray(stageHistory) ? stageHistory : [];

        // Intensity resolved from live Stage Engine score + lead metrics
        const level =
            serverScore?.label ||
            (score >= 81 ? 'Super Hot' : score >= 61 ? 'Hot' : score >= 31 ? 'Warm' : 'Cold');
        const emoji = score >= 81 ? '🔥' : score >= 61 ? '⚡' : score >= 31 ? '🌤' : '❄';
        const color =
            serverScore?.color ||
            (score >= 81 ? '#7C3AED' : score >= 61 ? '#EF4444' : score >= 31 ? '#F59E0B' : '#64748B');

        const purchaseIntent = { level, emoji, color };

        // Derive milestone completion from actual backend stageHistory + current stage
        const visitedStages = new Set(
            historyList.map((h: any) => resolveStageRank(h?.stage))
        );
        const currentRank = resolveStageRank(lead.stage);

        const closingProbability = {
            score: Math.max(0, Math.min(score || PIPELINE_STEPS[currentRank].prob, 100)),
            stages: PIPELINE_STEPS.map((step, idx) => {
                let status: 'completed' | 'active' | 'pending' = 'pending';
                if (idx < currentRank || (idx <= currentRank && visitedStages.has(idx) && idx < currentRank)) {
                    status = 'completed';
                } else if (idx === currentRank) {
                    status = currentRank === 4 ? 'completed' : 'active';
                } else if (visitedStages.has(idx)) {
                    status = 'completed';
                }
                return { label: step.label, prob: step.prob, status };
            }),
        };

        // Compute engagement risk from live latest activity timestamp
        const latestTs = activities.reduce((latest: number, act: any) => {
            const raw = act?.timestamp || act?.performedAt || act?.completedAt || act?.createdAt || act?.dueDate;
            const ms = raw ? new Date(raw).getTime() : 0;
            return ms > latest ? ms : latest;
        }, lead?.lastActivityAt ? new Date(lead.lastActivityAt).getTime() : 0);

        const daysSinceLast = latestTs > 0
            ? Math.floor((Date.now() - latestTs) / (1000 * 60 * 60 * 24))
            : null;

        let riskLevel: { status: string; color: string; reason: string };
        if (totalActs === 0) {
            riskLevel = { status: 'High Risk', color: '#EF4444', reason: 'No activities logged on server yet' };
        } else if (daysSinceLast !== null && daysSinceLast > 7) {
            riskLevel = { status: 'At Risk', color: '#F59E0B', reason: `No interaction in last ${daysSinceLast} days` };
        } else if (score < 35) {
            riskLevel = { status: 'Low Intent', color: '#F59E0B', reason: `Lead score ${score}% across ${totalActs} interactions` };
        } else {
            riskLevel = {
                status: 'Healthy',
                color: '#10B981',
                reason: daysSinceLast !== null
                    ? `${totalActs} logged interactions · Last active ${daysSinceLast === 0 ? 'today' : `${daysSinceLast}d ago`}`
                    : `${totalActs} logged interactions`,
            };
        }

        let playbookAction = 'Schedule qualification call and capture preferences';
        if (currentRank >= 3) {
            playbookAction = `Advance negotiation (${matchCount} matched deal${matchCount === 1 ? '' : 's'}) & issue updated quotation`;
        } else if (matchCount > 0 && currentRank >= 1) {
            playbookAction = `Share top matched deal${matchCount > 1 ? 's' : ''} (${matchCount} available) & schedule site visit`;
        } else if (totalActs > 0 && daysSinceLast !== null && daysSinceLast > 5) {
            playbookAction = `Follow up immediately — ${daysSinceLast} days since last recorded touchpoint`;
        } else if (totalActs >= 2) {
            playbookAction = 'Shortlist matching inventory units & confirm site visit slot';
        }

        return {
            purchaseIntent,
            closingProbability,
            riskLevel,
            playbookAction,
            score,
        };
    }, [lead, activities, stageHistory, matchingDeals, serverScore]);
};
