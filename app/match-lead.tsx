import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { getLeadById, getMatchingLeads, leadName, MatchTuneParams } from "@/services/leads.service";
import { getDealById, getMatchingDeals } from "@/services/deals.service";
import { getProjectById } from "@/services/projects.service";
import api from "@/services/api";
import { safeApiCallSingle } from "@/services/api.helpers";
import FormHeroHeader from "@/components/form/FormHeroHeader";
import { useFormTheme } from "@/components/form/FormPrimitives";
import { UnifiedMatchCenter } from "@/components/detail/UnifiedMatchCenter";

export default function MatchScreen() {
    const router = useRouter();
    const ft = useFormTheme();
    const { id, dealId, projectId } = useLocalSearchParams<{
        id?: string;
        dealId?: string;
        projectId?: string;
    }>();

    const mode: "deal" | "lead" = id ? "lead" : "deal";
    const entityId = String(id || dealId || projectId || "");

    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [entity, setEntity] = useState<any>(null);
    const [matches, setMatches] = useState<any[]>([]);
    const [excluded, setExcluded] = useState<any[]>([]);
    const [suggestions, setSuggestions] = useState<any[]>([]);

    const loadEntityAndMatches = useCallback(
        async (tune?: MatchTuneParams, isTuneRefresh = false) => {
            if (!entityId) {
                setLoading(false);
                return;
            }
            if (isTuneRefresh) setRefreshing(true);
            else setLoading(true);

            try {
                if (id) {
                    const [leadRes, matchRes] = await Promise.all([
                        isTuneRefresh ? Promise.resolve(null) : safeApiCallSingle<any>(() => getLeadById(id)),
                        getMatchingDeals(id, tune),
                    ]);
                    if (leadRes?.data) setEntity(leadRes.data);
                    const list = Array.isArray(matchRes?.data)
                        ? matchRes.data
                        : Array.isArray(matchRes)
                          ? matchRes
                          : [];
                    setMatches(list);
                    setExcluded(Array.isArray(matchRes?.excluded) ? matchRes.excluded : []);
                    setSuggestions(Array.isArray(matchRes?.suggestions) ? matchRes.suggestions : []);
                } else if (dealId) {
                    const [dealRes, matchRes] = await Promise.all([
                        isTuneRefresh ? Promise.resolve(null) : safeApiCallSingle<any>(() => getDealById(dealId)),
                        getMatchingLeads(dealId, tune),
                    ]);
                    if (dealRes?.data) setEntity(dealRes.data);
                    const list = Array.isArray(matchRes?.matchingLeads)
                        ? matchRes.matchingLeads
                        : Array.isArray(matchRes?.data?.matchingLeads)
                          ? matchRes.data.matchingLeads
                          : Array.isArray(matchRes?.data)
                            ? matchRes.data
                            : Array.isArray(matchRes)
                              ? matchRes
                              : [];
                    setMatches(list);
                    setExcluded(Array.isArray(matchRes?.excluded) ? matchRes.excluded : []);
                    setSuggestions(Array.isArray(matchRes?.suggestions) ? matchRes.suggestions : []);
                } else if (projectId) {
                    const [projRes, matchRes] = await Promise.all([
                        isTuneRefresh ? Promise.resolve(null) : safeApiCallSingle<any>(() => getProjectById(projectId)),
                        api.get("/leads/match", {
                            params: {
                                projectId,
                                ...(tune || {}),
                            },
                        }),
                    ]);
                    if (projRes?.data) setEntity(projRes.data);
                    const data = matchRes?.data || {};
                    const list = Array.isArray(data?.matchingLeads)
                        ? data.matchingLeads
                        : Array.isArray(data?.data)
                          ? data.data
                          : [];
                    setMatches(list);
                    setExcluded(Array.isArray(data?.excluded) ? data.excluded : []);
                    setSuggestions(Array.isArray(data?.suggestions) ? data.suggestions : []);
                }
            } catch (err) {
                console.warn("[MatchScreen] Fetch failed:", err);
            } finally {
                setLoading(false);
                setRefreshing(false);
            }
        },
        [id, dealId, projectId, entityId]
    );

    useEffect(() => {
        loadEntityAndMatches(undefined, false);
    }, [loadEntityAndMatches]);

    const subtitle = id
        ? leadName(entity) || "Lead Matches"
        : dealId
          ? [entity?.unitNo || entity?.unitNumber, entity?.projectName].filter(Boolean).join(" • ") || "Deal Matches"
          : entity?.name || "Project Lead Matches";

    return (
        <View style={[styles.container, { backgroundColor: ft.pageBg }]}>
            <FormHeroHeader
                title="Match Center"
                subtitle={subtitle}
                badgeLabel={mode === "lead" ? "PROPERTIES" : "LEADS"}
                onBack={() => (router.canGoBack() ? router.back() : router.replace("/(tabs)/leads"))}
            />

            {loading ? (
                <View style={styles.center}>
                    <ActivityIndicator size="large" color={ft.accentBlueSolid} />
                </View>
            ) : (
                <UnifiedMatchCenter
                    mode={mode}
                    entityId={entityId}
                    entity={entity}
                    matches={matches}
                    excluded={excluded}
                    suggestions={suggestions}
                    loading={refreshing}
                    onRefreshMatches={(tune) => loadEntityAndMatches(tune, true)}
                    onPostDispatch={() => loadEntityAndMatches(undefined, true)}
                />
            )}
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1 },
    center: { flex: 1, justifyContent: "center", alignItems: "center" },
});
