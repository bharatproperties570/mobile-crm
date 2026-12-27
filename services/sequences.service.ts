import api from "./api";

/**
 * SequencesService — Mobile CRM
 *
 * Enterprise Design:
 *   - Aligned with backend /api/automations/sequences routes
 *   - Normalizes backend Sequence and SequenceEnrollment models safely
 *   - Never fabricates sequence IDs or unenroll successes on failure
 */

export interface Sequence {
    id: string;
    _id?: string;
    name: string;
    description?: string;
    module: string;
    purpose?: string;
    trigger?: { type: string; minScore?: number; maxScore?: number };
    active: boolean;
    steps: SequenceStep[];
    exitConditions?: { onDealCreated?: boolean; onLost?: boolean };
    createdAt?: string;
}

export interface SequenceStep {
    id: number | string;
    day: number;
    time: string;
    type: "Call" | "WhatsApp" | "Site Visit" | "Reminder" | "Email" | "Property Match" | string;
    instruction: string;
}

export interface SequenceEnrollment {
    id: string;
    entityId: string;
    sequenceId: string;
    sequenceName?: string;
    status: "active" | "paused" | "completed" | "stopped" | "exited" | "failed";
    enrolledBy: "trigger" | "sequence_engine" | "manual" | "mobile_agent" | "system";
    enrolledAt: string;
    currentStep?: number;
    nextStepAt?: string;
}

export interface EnrollmentCheckResult {
    enrolled: boolean;
    status: SequenceEnrollment["status"] | null;
    enrolledBy: SequenceEnrollment["enrolledBy"] | null;
    enrollment?: SequenceEnrollment;
}

function mapActionTypeToLabel(actionType?: string): string {
    switch (actionType) {
        case "send_whatsapp": return "WhatsApp";
        case "send_email": return "Email";
        case "create_task": return "Reminder";
        default: return actionType || "Reminder";
    }
}

function normalizeSequence(raw: any): Sequence {
    const rawSteps = Array.isArray(raw?.steps) ? raw.steps : [];
    return {
        id: String(raw?._id || raw?.id || ""),
        _id: raw?._id,
        name: raw?.name || "Unnamed Sequence",
        description: raw?.description,
        module: raw?.module || "leads",
        purpose: raw?.purpose || raw?.module || "leads",
        trigger: raw?.trigger,
        active: raw?.active !== undefined ? Boolean(raw.active) : Boolean(raw?.isActive ?? true),
        steps: rawSteps.map((s: any, idx: number) => ({
            id: s?.stepId || s?.id || s?.stepNumber || idx + 1,
            day: typeof s?.day === "number" ? s.day : (s?.delay?.amount ?? idx),
            time: s?.time || s?.executionWindow?.startTime || "09:00",
            type: s?.type || mapActionTypeToLabel(s?.action?.type),
            instruction: s?.instruction || s?.action?.instruction || "Scheduled step",
        })),
        exitConditions: raw?.exitConditions || raw?.exitCriteria?.exitConditions,
        createdAt: raw?.createdAt,
    };
}

function normalizeEnrollment(raw: any): SequenceEnrollment {
    const seqObj = typeof raw?.sequenceId === "object" && raw.sequenceId !== null ? raw.sequenceId : null;
    const sequenceId = String(seqObj?._id || raw?.sequenceId || "");
    return {
        id: String(raw?._id || raw?.id || `${sequenceId}_${raw?.entityId}`),
        entityId: String(raw?.entityId || ""),
        sequenceId,
        sequenceName: seqObj?.name || raw?.sequenceName,
        status: raw?.status || "active",
        enrolledBy: raw?.enrolledBy || "sequence_engine",
        enrolledAt: raw?.enrolledAt || raw?.createdAt || new Date().toISOString(),
        currentStep: raw?.currentStepNumber ?? raw?.currentStep ?? 1,
        nextStepAt: raw?.nextExecutionAt || raw?.nextStepAt,
    };
}

/**
 * Fetch active sequences for leads module from /api/automations/sequences.
 */
export const getLeadSequences = async (moduleName = "leads"): Promise<Sequence[]> => {
    try {
        const { data } = await api.get("/automations/sequences");
        const list = Array.isArray(data) ? data : (Array.isArray(data?.data) ? data.data : []);
        const target = moduleName.toLowerCase();
        return list
            .map(normalizeSequence)
            .filter((s: Sequence) => s.active && (!s.module || s.module.toLowerCase().includes(target) || (target.startsWith("contact") && s.module.toLowerCase().includes("lead"))));
    } catch (error: any) {
        console.warn("[SequencesService] Failed to fetch sequences:", error?.message);
        return [];
    }
};

/**
 * Get all enrollments for a given entity from /api/automations/sequences/enrollments/:entityId.
 */
export const getLeadEnrollments = async (leadId: string): Promise<SequenceEnrollment[]> => {
    if (!leadId) return [];
    try {
        const { data } = await api.get(`/automations/sequences/enrollments/${encodeURIComponent(leadId)}`);
        const list = Array.isArray(data) ? data : (Array.isArray(data?.data) ? data.data : []);
        return list.map(normalizeEnrollment);
    } catch (error: any) {
        console.warn("[SequencesService] Failed to fetch enrollments:", error?.message);
        return [];
    }
};

/**
 * Check if a lead is currently enrolled in a specific sequence.
 */
export const checkEnrollmentStatus = async (
    leadId: string,
    sequenceId: string
): Promise<EnrollmentCheckResult> => {
    const enrollments = await getLeadEnrollments(leadId);
    const match = enrollments.find(
        (e) => e.sequenceId === sequenceId && (e.status === "active" || e.status === "paused")
    );
    if (match) {
        return {
            enrolled: true,
            status: match.status,
            enrolledBy: match.enrolledBy,
            enrollment: match,
        };
    }
    return { enrolled: false, status: null, enrolledBy: null };
};

/**
 * Enroll a lead in a sequence via POST /api/automations/sequences/:id/enroll.
 */
export const enrollLeadInSequence = async (
    leadId: string,
    sequenceId: string,
    moduleName: "leads" | "contacts" = "leads"
): Promise<{ success: boolean; jobId?: string; message?: string; error?: string; alreadyEnrolled?: boolean }> => {
    try {
        const { data } = await api.post(`/automations/sequences/${encodeURIComponent(sequenceId)}/enroll`, {
            entityId: leadId,
            module: moduleName,
        });

        if (data?.success) {
            return {
                success: true,
                alreadyEnrolled: Boolean(data.alreadyEnrolled),
                message: data.message || "Sequence enrolled successfully",
            };
        }
        return { success: false, error: data?.error || data?.message || "Enrollment failed" };
    } catch (err: any) {
        const errMsg = err?.response?.data?.error || err?.response?.data?.message || err?.message || "Network error";
        console.error("[SequencesService] enrollLeadInSequence failed:", errMsg);
        return { success: false, error: errMsg };
    }
};

/**
 * Stop/unenroll a lead from an active sequence via POST /api/automations/sequences/:id/unenroll.
 */
export const unenrollLeadFromSequence = async (
    leadId: string,
    sequenceId: string
): Promise<{ success: boolean; message?: string; error?: string }> => {
    try {
        const { data } = await api.post(`/automations/sequences/${encodeURIComponent(sequenceId)}/unenroll`, {
            entityId: leadId,
        });
        if (data?.success) {
            return {
                success: true,
                message: data.message || "Lead unenrolled from sequence",
            };
        }
        return { success: false, error: data?.error || data?.message || "Unenroll failed" };
    } catch (err: any) {
        const errMsg = err?.response?.data?.error || err?.response?.data?.message || err?.message || "Network error";
        console.error("[SequencesService] unenrollLeadFromSequence failed:", errMsg);
        return { success: false, error: errMsg };
    }
};
