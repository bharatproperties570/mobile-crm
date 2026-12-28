export interface FeedbackTemplateContext {
    inventory: any;
    selectedOwner: string;
    result: string;
    reason: string;
    nextActionType: string;
    nextActionDate: string;
    nextActionTime: string;
    scheduleFollowUp: boolean;
    employeeName: string;
    employeeMobile: string;
    getLookupValue?: (type: string, val: any) => string;
}

export interface FeedbackTemplateInputs {
    crmWaTemplates?: any[];
    metaWaTemplates?: any[];
    smsTemplatesList?: any[];
    triggersList?: any[];
    masterFields?: any;
}

export const OUTCOME_TO_BASE_ID: Record<string, string> = {
    'Interested / Hot': 'fb_interested_hot',
    'Interested / Warm': 'fb_interested_warm',
    'Request Call Back': 'fb_callback',
    'Not Interested': 'fb_not_interested',
    'Busy / Driving': 'fb_busy_driving',
    'Switch Off / Unreachable': 'fb_switch_off',
    'Market Feedback': 'fb_market_feedback',
    'General Inquiry': 'fb_general_inquiry',
    'Wrong Number / Invalid': 'fb_wrong_number',
};

// Mirror of Web CRM src/constants/templates.js feedback defaults (used only if live DB templates lack an entry)
export const WEB_DEFAULT_WA_FEEDBACK: Record<string, string> = {
    fb_interested_hot_wa:
        "Hi {owner}, great to hear from you regarding {{unit_number}}! I'm finalizing the details for our {{due_date}} meeting. Please keep the original documents ready.",
    fb_interested_warm_wa:
        "Hi {owner}, thank you for your time discussing {{unit_number}}. I've noted your interest for {{lead_status}}. I will share some market comparisons shortly.",
    fb_callback_wa:
        "Hi {owner}, apologies for the interruption. I will call you back at {{due_date}} regarding {{unit_number}} as requested.",
    fb_not_interested_wa:
        "Hi {owner}, thank you for the update on {{unit_number}}. I've updated the record as {{lead_status}}. Do reach out if your plans change.",
    fb_busy_driving_wa:
        "Hi {owner}, I tried calling you regarding {{unit_number}}. I'll reach out again later today. Sorry for the interruption.",
    fb_switch_off_wa:
        "Hi {owner}, we tried reaching you about {{unit_number}} but couldn't connect. We'll try again soon. Please call us back at your convenience.",
    fb_market_feedback_wa:
        "Hi {owner}, thank you for the insight on {{unit_number}}. If you decide to proceed with sale or rent, I have active buyers ready. Do keep us in mind!",
    fb_general_inquiry_wa:
        "Hi {owner}, thank you for your inquiry about {{unit_number}}. Our team will get back to you shortly with the details you requested.",
    fb_wrong_number_wa:
        "Hi, we tried reaching the registered contact for {unit} but the number seems incorrect. Please help us update the contact details.",
};

export const WEB_DEFAULT_SMS_FEEDBACK: Record<string, string> = {
    fb_interested_hot_sms: "{unit} Update: Hi {{full_name}}, finalized meeting for {{due_date}}. Please keep documents ready.",
    fb_interested_warm_sms: "Hi {owner}, thanks for discussing {{unit_number}}. Noted your interest as {{lead_status}}. Will share details soon.",
    fb_callback_sms: "Hi {owner}, will call you back at {{due_date}} regarding {{unit_number}}. Sorry for the interruption.",
    fb_not_interested_sms: "Hi {owner}, noted on {{unit_number}} as {{lead_status}}. Reach out if plans change. Thanks.",
    fb_busy_driving_sms: "Hi {owner}, tried calling for {{unit_number}}. Will call again later. Thanks — Bharat Properties",
    fb_switch_off_sms: "Hi, we tried reaching the contact for {unit} but couldn't connect. Please call us back. - Bharat Properties",
    fb_market_feedback_sms: "Hi {owner}, thanks for feedback on {{unit_number}}. Contact us if you decide to sell/rent. Active buyers ready — Bharat Properties",
    fb_general_inquiry_sms: "Hi {owner}, noted your inquiry on {{unit_number}}. Our team will connect shortly. - Bharat Properties",
    fb_wrong_number_sms: "Contact mismatch for {unit}. Please share correct owner number. - Bharat Properties",
};

const OBJECT_ID_RE = /^[0-9a-fA-F]{24}$/;

function resolveStr(val: any, type?: string, getLookupValue?: (t: string, v: any) => string): string {
    if (!val) return '';
    if (typeof val === 'object') {
        const direct = val.lookup_value || val.name || val.label || val.title || '';
        if (direct && !OBJECT_ID_RE.test(String(direct))) return String(direct).trim();
        const idCandidate = val._id || val.id;
        if (idCandidate && type && getLookupValue) {
            const resolved = getLookupValue(type, idCandidate);
            if (resolved && resolved !== '—' && !OBJECT_ID_RE.test(resolved)) return resolved;
        }
        return '';
    }
    const str = String(val).trim();
    if (!str) return '';
    if (OBJECT_ID_RE.test(str) && type && getLookupValue) {
        const resolved = getLookupValue(type, str);
        if (resolved && resolved !== '—' && !OBJECT_ID_RE.test(resolved)) return resolved;
        return '';
    }
    return OBJECT_ID_RE.test(str) ? '' : str;
}

function extractBodyText(tpl: any): string {
    if (!tpl) return '';
    if (typeof tpl.body === 'string' && tpl.body.trim()) return tpl.body;
    if (typeof tpl.content === 'string' && tpl.content.trim()) return tpl.content;
    if (Array.isArray(tpl.components)) {
        const bodyComp = tpl.components.find((c: any) => String(c?.type || '').toUpperCase() === 'BODY');
        if (typeof bodyComp?.text === 'string' && bodyComp.text.trim()) return bodyComp.text;
    }
    return '';
}

export function buildFeedbackAutomationMessages(
    ctx: FeedbackTemplateContext,
    inputs: FeedbackTemplateInputs
) {
    const {
        inventory,
        selectedOwner,
        result,
        reason,
        nextActionType,
        nextActionDate,
        nextActionTime,
        scheduleFollowUp,
        employeeName,
        employeeMobile,
        getLookupValue,
    } = ctx;

    const {
        crmWaTemplates = [],
        metaWaTemplates = [],
        smsTemplatesList = [],
        triggersList = [],
        masterFields = {},
    } = inputs;

    const resultStr = resolveStr(result) || String(result || '');
    const reasonStr = resolveStr(reason) || String(reason || '');
    const baseId = OUTCOME_TO_BASE_ID[resultStr] || 'fb_interested_warm';

    const ownerName = (selectedOwner || '').trim() || "Sir/Ma'am";
    const empName = (employeeName || '').trim() || 'Your Agent';
    const empMobile = (employeeMobile || '').trim() || 'our support team';

    const cat = resolveStr(inventory?.category || inventory?.propertyType, 'Category', getLookupValue) || 'Property';
    const subCat = resolveStr(inventory?.subCategory, 'SubCategory', getLookupValue) || '';
    const proj =
        resolveStr(inventory?.projectName, 'Project', getLookupValue) ||
        resolveStr(inventory?.projectId, 'Project', getLookupValue) ||
        resolveStr(inventory?.area, 'Location', getLookupValue) ||
        '';
    const unitNoStr = String(inventory?.unitNo || inventory?.unitNumber || '').trim();

    const detailedType = [cat, subCat, proj].filter(Boolean).join(' in ');
    const unitInfo = detailedType ? `${detailedType} (Unit ${unitNoStr || 'N/A'})` : `Unit ${unitNoStr || 'N/A'}`;
    const actionTypeLabel = nextActionType || 'Follow Up';
    const timeStr =
        scheduleFollowUp && nextActionTime
            ? `${nextActionTime} on ${nextActionDate}`
            : 'No further action';
    const discussionSummary = scheduleFollowUp
        ? `${resultStr}${reasonStr ? ` (${reasonStr})` : ''}. ${actionTypeLabel}: ${timeStr}`
        : `${resultStr}${reasonStr ? ` (${reasonStr})` : ''}`;

    const interpolate = (raw: string): string => {
        if (!raw) return '';
        return raw
            .replace(/\{\{OwnerName\}\}/gi, ownerName)
            .replace(/\{\{full_name\}\}/gi, ownerName)
            .replace(/\{\{first_name\}\}/gi, ownerName)
            .replace(/\{\{EmployeeName\}\}/gi, empName)
            .replace(/\{\{agent_name\}\}/gi, empName)
            .replace(/\{\{PropertyType\}\}/gi, unitInfo)
            .replace(/\{\{Category\}\}/gi, cat)
            .replace(/\{\{SubCategory\}\}/gi, subCat || cat)
            .replace(/\{\{ProjectName\}\}/gi, proj)
            .replace(/\{\{project_name\}\}/gi, proj)
            .replace(/\{\{UnitNumber\}\}/gi, unitNoStr)
            .replace(/\{\{unit_number\}\}/gi, unitNoStr)
            .replace(/\{\{DiscussionSummary\}\}/gi, discussionSummary)
            .replace(/\{\{EmployeeMobile\}\}/gi, empMobile)
            .replace(/\{\{agent_mobile\}\}/gi, empMobile)
            .replace(/\{\{due_date\}\}/gi, timeStr)
            .replace(/\{\{lead_status\}\}/gi, reasonStr || resultStr)
            .replace(/\{owner\}/gi, ownerName)
            .replace(/\{unit\}/gi, unitInfo)
            .replace(/\{time\}/gi, timeStr)
            .replace(/\{reason\}/gi, reasonStr || resultStr);
    };

    // Priority 1: Live template configured with systemContext='feedback_form' (CRM Settings -> Meta Flow)
    const mergedWaCatalog = [...crmWaTemplates];
    metaWaTemplates.forEach((mt: any) => {
        if (!mt) return;
        const idx = mergedWaCatalog.findIndex(
            (t: any) =>
                (t?.name && mt?.name && t.name === mt.name) ||
                (t?.id && mt?.id && String(t.id) === String(mt.id))
        );
        if (idx >= 0) {
            mergedWaCatalog[idx] = { ...mt, ...mergedWaCatalog[idx] };
        } else {
            mergedWaCatalog.push(mt);
        }
    });

    const contextTemplate =
        mergedWaCatalog.find(
            (t: any) =>
                Array.isArray(t?.systemContext) && t.systemContext.includes('feedback_form')
        ) ||
        mergedWaCatalog.find(
            (t: any) => String(t?.name || '').trim().toLowerCase() === 'property_owner_feedback'
        ) ||
        null;

    let waRaw = extractBodyText(contextTemplate);
    let resolvedWaTemplateName =
        contextTemplate?.name && /^[a-z0-9_]+$/.test(String(contextTemplate.name))
            ? String(contextTemplate.name)
            : 'property_owner_feedback';

    // Priority 2: Active automation trigger for inventory_feedback_submitted
    if (!waRaw) {
        const fbTrigger = triggersList.find(
            (t: any) => t?.event === 'inventory_feedback_submitted' && t?.isActive
        );
        const fbAction = fbTrigger?.actions?.find(
            (a: any) => a?.type === 'send_communication' && a?.channel === 'whatsapp'
        );
        const targetTplId = fbAction?.templateId || `${baseId}_wa`;
        const matched = mergedWaCatalog.find(
            (t: any) =>
                String(t?.id || '') === String(targetTplId) ||
                String(t?._id || '') === String(targetTplId) ||
                String(t?.name || '') === String(targetTplId)
        );
        waRaw = extractBodyText(matched);
    }

    // Priority 3: DB per-outcome responseTemplates or exact Web CRM defaults
    const dbOutcomeTpl = masterFields?.responseTemplates?.[resultStr] || {};
    if (!waRaw) {
        waRaw =
            dbOutcomeTpl.whatsapp ||
            WEB_DEFAULT_WA_FEEDBACK[`${baseId}_wa`] ||
            `Hello {{OwnerName}},\n\nThis is {{EmployeeName}} from Bharat Properties.\n\nRegarding your {{PropertyType}}:\n\nDiscussion Summary: {{DiscussionSummary}}\n\nFor any queries, contact us at {{EmployeeMobile}}.`;
    }

    // SMS template resolution: live DB templates -> masterFields.responseTemplates -> Web CRM defaults
    const matchedSmsTpl = smsTemplatesList.find(
        (t: any) =>
            String(t?.id || '') === `${baseId}_sms` ||
            String(t?._id || '') === `${baseId}_sms` ||
            String(t?.systemContext || '').includes('feedback_form')
    );
    const smsRaw =
        matchedSmsTpl?.body ||
        matchedSmsTpl?.content ||
        dbOutcomeTpl.sms ||
        WEB_DEFAULT_SMS_FEEDBACK[`${baseId}_sms`] ||
        `Update regarding ${unitInfo}`;

    const emailRaw =
        dbOutcomeTpl.email ||
        `Hi {{full_name}}, regarding {{PropertyType}} — {{DiscussionSummary}}. Regards, {{EmployeeName}}, Bharat Properties.`;

    const waTemplateComponents = [
        { type: 'text', parameter_name: 'ownername', text: ownerName },
        { type: 'text', parameter_name: 'employeename', text: empName },
        { type: 'text', parameter_name: 'subcategory', text: subCat || cat },
        { type: 'text', parameter_name: 'unitnumber', text: unitNoStr },
        { type: 'text', parameter_name: 'projectname', text: proj },
        { type: 'text', parameter_name: 'discussionsummary', text: discussionSummary },
        { type: 'text', parameter_name: 'agent_mobile', text: empMobile },
        { type: 'text', parameter_name: 'OwnerName', text: ownerName },
        { type: 'text', parameter_name: 'EmployeeName', text: empName },
        { type: 'text', parameter_name: 'PropertyType', text: unitInfo },
        { type: 'text', parameter_name: 'Category', text: cat },
        { type: 'text', parameter_name: 'SubCategory', text: subCat },
        { type: 'text', parameter_name: 'ProjectName', text: proj },
        { type: 'text', parameter_name: 'UnitNumber', text: unitNoStr },
        { type: 'text', parameter_name: 'DiscussionSummary', text: discussionSummary },
        { type: 'text', parameter_name: 'EmployeeMobile', text: empMobile },
    ];

    return {
        channelMessages: {
            whatsapp: interpolate(waRaw),
            sms: interpolate(smsRaw),
            email: interpolate(emailRaw),
        },
        emailSubject: `Update regarding ${unitInfo}`,
        waTemplateName: resolvedWaTemplateName,
        smsTemplateId: matchedSmsTpl?._id || matchedSmsTpl?.id || '',
        waTemplateComponents,
    };
}
