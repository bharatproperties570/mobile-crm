/**
 * Shared Site Visit telemetry summarizer for Mobile CRM lists & lead timelines.
 */
export interface SiteVisitStopHighlight {
    stopNumber: number;
    project: string;
    unit: string;
    rating: number | null;
    interest: string;
    comment: string;
    isSkipped: boolean;
    skippedReason: string;
    arrived: boolean;
    revisitRequested: boolean;
}

export interface SiteVisitSummary {
    total: number;
    ratedCount: number;
    skippedCount: number;
    arrivedCount: number;
    revisitCount: number;
    avgRating: number | null;
    highlights: SiteVisitStopHighlight[];
}

export function summarizeSiteVisitStops(visitedProperties?: any[]): SiteVisitSummary | null {
    if (!Array.isArray(visitedProperties) || visitedProperties.length === 0) {
        return null;
    }

    let ratedCount = 0;
    let ratingSum = 0;
    let skippedCount = 0;
    let arrivedCount = 0;
    let revisitCount = 0;
    const highlights: SiteVisitStopHighlight[] = [];

    visitedProperties.forEach((prop, idx) => {
        if (!prop || typeof prop !== 'object') return;
        const st = String(prop.status || 'READY').toUpperCase();
        const isSkipped = st === 'SKIPPED' || st === 'REFUSED';
        const hasRating = prop.clientRating !== undefined && prop.clientRating !== null && Number(prop.clientRating) > 0;
        const isSubmitted = st === 'FEEDBACK_SUBMITTED' || hasRating;

        if (isSkipped) skippedCount++;
        if (isSubmitted) {
            ratedCount++;
            if (hasRating) ratingSum += Number(prop.clientRating);
        }
        if (prop.arrivedAt || prop.unitRevealed) arrivedCount++;
        if (prop.revisitRequested) revisitCount++;

        const unit = String(prop.property || prop.unitNo || '').trim();
        const comment = String(prop.clientComments || prop.feedback || '').trim();
        if (comment || isSkipped || hasRating || prop.arrivedAt) {
            highlights.push({
                stopNumber: idx + 1,
                project: prop.project || 'Property',
                unit,
                rating: hasRating ? Number(prop.clientRating) : null,
                interest: prop.clientInterest || '',
                comment,
                isSkipped,
                skippedReason: prop.skippedReason || '',
                arrived: Boolean(prop.arrivedAt || prop.unitRevealed),
                revisitRequested: Boolean(prop.revisitRequested),
            });
        }
    });

    const avgRating = ratingSum > 0 && ratedCount > 0
        ? Number((ratingSum / ratedCount).toFixed(1))
        : null;

    return {
        total: visitedProperties.length,
        ratedCount,
        skippedCount,
        arrivedCount,
        revisitCount,
        avgRating,
        highlights,
    };
}
