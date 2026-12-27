import api from "./api";
import { safeApiCallSingle } from "./api.helpers";

export interface DashboardStats {
    activities: {
        overdue: number;
        today: number;
        upcoming: number;
        thisMonth?: number;
    };
    performance: {
        target: number;
        achieved: number;
        remaining: number;
        conversion: number;
        revenue: number;
        trend: number;
        pipelineValue?: number;
        pendingCommission?: number;
        avgResponseTime?: string;
        leadVelocity?: string;
        newLeadsThisMonth?: number;
        dealsThisMonth?: number;
        mtdLeads?: number;
        mtdCommission?: number;
    };
    reengagedCount?: number;
    nfaCount?: number;
    leads: {
        status: string;
        count: number;
    }[];
    deals: {
        stage: string;
        count: number;
        value: number;
    }[];
    inventoryHealth: {
        status: string;
        count: number;
    }[];
    aiAlertHub?: {
        followupFailure: any[];
        hotLeads: any[];
        stuckDeals?: any[];
        inventory?: any[];
    };
    agenda?: {
        siteVisits: any[];
        tasks: any[];
    };
    projects?: number;
    projectList?: any[];
    recentActivityFeed?: any[];
    leadSourceStats?: { source: string; count: number }[];
    activityTypeBreakdown?: { _id: string; count: number }[];
    leadTrend?: {
        categories: string[];
        series: { name: string; data: number[] }[];
    };
    cashFlowProjection?: {
        categories: string[];
        series: { name: string; data: number[] }[];
        dealsPerMonth?: number[];
    };
    revenueBySource?: {
        categories: string[];
        series: { name: string; data: number[] }[];
    };
    autoSuggestions?:
        | { type?: string; text: string }[]
        | {
              leads: any[];
              performance: any[];
              pipeline: any[];
              strategy: any[];
          };
    recentDeals?: {
        unitNo?: string;
        project?: any;
        stage?: string;
        value?: number;
        updatedAt?: string;
    }[];
    priceTrendDeals?: any[];
}

export interface AIIntelligenceStats {
    aiAdoption?: {
        count: number;
        label: string;
        description: string;
    };
    portfolios?: {
        total: number;
        views: number;
        engagementRate: number;
    };
    discovery?: {
        newMatchesMTD: number;
        efficiencyGain?: string;
    };
    roiSignals?: {
        label: string;
        value: string | number;
        detail: string;
    }[];
}

export interface MarketPulseBenchmark {
    _id?: string;
    location: string;
    subCategory?: string;
    avgClosedRPU?: number;
    trendPct?: number | null;
    dealCount?: number;
    areaUnit?: string;
}

export interface MarketPulseData {
    hotMarkets: MarketPulseBenchmark[];
    stableMarkets: MarketPulseBenchmark[];
    downMarkets: MarketPulseBenchmark[];
}

export interface RentalOperationsDashboardPayload {
    periodKey?: string;
    kpis?: {
        activeTenanciesCount?: number;
        vacantRentalInventoryCount?: number;
        rentDueThisMonth?: number;
        rentCollectedThisMonth?: number;
        overdueCount?: number;
        overdueRentAmount?: number;
        partialPaymentsCount?: number;
        ownerPayableBalances?: number;
        pendingSettlementsCount?: number;
        pendingSettlementsAmount?: number;
        upcomingExpiriesCount?: number;
        renewalPipelineCount?: number;
        openMaintenanceCount?: number;
        unreconciledPaymentsCount?: number;
    };
    propertyPerformance?: {
        tenancyId: string;
        tenancyNumber: string;
        property?: { projectName?: string; unitNo?: string };
        owner?: { name?: string; surname?: string };
        rm?: { fullName?: string };
        monthlyRent?: number;
        totalBilled?: number;
        totalCollected?: number;
        overdueBalance?: number;
        renewalStatus?: string;
        leaseEndDate?: string;
    }[];
}

export async function getDashboardStats(params?: { userId?: string; teamId?: string }) {
    return safeApiCallSingle<DashboardStats>(() => api.get("/dashboard/stats", { params }));
}

export async function getAIIntelligenceStats(params?: { userId?: string; teamId?: string }): Promise<AIIntelligenceStats | null> {
    try {
        const res = await api.get("/dashboard/ai-intelligence", { params });
        if (res.data?.success && res.data?.data) {
            return res.data.data as AIIntelligenceStats;
        }
        return null;
    } catch {
        return null;
    }
}

export async function getMarketPulse(limit = 5): Promise<MarketPulseData | null> {
    try {
        const res = await api.get("/pricing/market-pulse", { params: { limit } });
        if ((res.data?.status === "success" || res.data?.success) && res.data?.data) {
            return res.data.data as MarketPulseData;
        }
        return null;
    } catch {
        return null;
    }
}

export interface TeamLeaderboardEntry {
    id: string;
    name: string;
    dealsClosed: number;
    dealValue?: number;
    siteVisits: number;
    callsCompleted: number;
    score: number;
}

export async function getTeamLeaderboard(
    limit = 5,
    params?: { userId?: string; teamId?: string }
): Promise<TeamLeaderboardEntry[]> {
    try {
        const res = await api.get("/dashboard/leaderboard", { params: { limit, ...(params || {}) } });
        if (res.data?.success && Array.isArray(res.data?.data)) {
            return res.data.data as TeamLeaderboardEntry[];
        }
        return [];
    } catch {
        return [];
    }
}

export async function getRentalCommandTelemetry(periodKey: string): Promise<{
    dashboard: RentalOperationsDashboardPayload | null;
    performance: { monthlyCollectionRatePercent?: number } | null;
}> {
    const [opsRes, perfRes] = await Promise.all([
        api.get("/rental/analytics/operations-dashboard", { params: { periodKey } }).catch(() => null),
        api.get("/rental/analytics/performance", { params: { periodKey } }).catch(() => null),
    ]);
    return {
        dashboard: opsRes?.data?.data || null,
        performance: perfRes?.data?.data || null,
    };
}
