export type NotificationCategory = 'match' | 'reminder' | 'messaging' | 'alert' | 'lead_deal' | 'system';

export interface NotificationPresentation {
  category: NotificationCategory;
  cleanTitle: string;
  cleanMessage: string;
  matchPercent: number | null;
  leadId: string | null;
  leadName: string;
  leadMobile: string;
  dealId: string | null;
  dealSummary: string;
  extraCount: number;
}

export function classifyNotificationCategory(notification: any = {}): NotificationCategory {
  const type = String(notification?.type || '').toLowerCase();
  const metaTag = String(notification?.metadata?.categoryTag || '').toLowerCase();
  const title = String(notification?.title || '');
  const message = String(notification?.message || '');

  if (
    metaTag === 'match' ||
    type === 'inventorymatch' ||
    type === 'scheduled_match' ||
    type === 'deal_match' ||
    notification?.metadata?.matchPercent != null ||
    /\b\d{1,3}%\s*(?:match|fit)\b/i.test(`${title} ${message}`)
  ) {
    return 'match';
  }

  if (
    metaTag === 'reminder' ||
    type === 'reminder' ||
    type === 'task' ||
    type === 'activity' ||
    type === 'system_notification' ||
    /\breminder\b|\bdue\b/i.test(`${title} ${message}`)
  ) {
    return 'reminder';
  }

  if (type === 'messaging' || type === 'whatsapp' || type === 'call' || type === 'sms') {
    return 'messaging';
  }

  if (
    type === 'conflictalerts' ||
    type === 'warning' ||
    type === 'pending_call_resolution' ||
    notification?.priority === 'urgent'
  ) {
    return 'alert';
  }

  if (
    type === 'assignment' ||
    type === 'assignments' ||
    type === 'lead' ||
    type === 'deal' ||
    type === 'leads' ||
    type === 'stagechanges' ||
    type === 'stage_change' ||
    type === 'publicforms' ||
    type === 'mentions'
  ) {
    return 'lead_deal';
  }

  return 'system';
}

export function formatNotificationTime(dateString?: string): string {
  if (!dateString) return '';
  const date = new Date(dateString);
  if (Number.isNaN(date.getTime())) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
  if (diffSec < 60) return 'Now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  if (diffSec < 604800) return `${Math.floor(diffSec / 86400)}d ago`;
  return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

export function extractNotificationPresentation(notification: any = {}): NotificationPresentation {
  const category = classifyNotificationCategory(notification);
  const rawTitle = String(notification?.title || '').trim();
  const rawMessage = String(notification?.message || '').trim();
  const meta = notification?.metadata && typeof notification.metadata === 'object' ? notification.metadata : {};

  let cleanTitle = rawTitle;
  const cleanMessage = rawMessage
    .replace(/^Reminder:\s*You have a\s*/i, '')
    .replace(/\s*due at 12:00:00 AM$/i, '')
    .trim();

  if (cleanTitle === 'System Alert' && /^call|^site visit|^meeting|^task|^email/i.test(cleanMessage)) {
    cleanTitle = '📞 Activity Reminder';
  }

  let matchPercent: number | null = meta.matchPercent ?? meta.score ?? null;
  if (matchPercent == null) {
    const pctMatch = `${rawTitle} ${rawMessage}`.match(/\b(\d{1,3})%\s*(?:match|fit|score)?/i);
    if (pctMatch) matchPercent = Number(pctMatch[1]);
  }
  if (matchPercent != null && (!Number.isFinite(Number(matchPercent)) || Number(matchPercent) <= 0)) {
    matchPercent = null;
  }

  const leadName = String(meta.leadName || meta.contactName || meta.participantName || '').trim();
  let leadMobile = String(meta.leadMobile || meta.contactMobile || meta.number || '').trim();
  if (!leadMobile) {
    const phoneMatch = rawMessage.match(/\b([6-9]\d{9})\b/);
    if (phoneMatch) leadMobile = phoneMatch[1];
  }

  const metaUnit = meta.unitNo || meta.unitNumber || '';
  const unitFallbackMatch = !metaUnit && category === 'match'
    ? rawMessage.match(/\b(?:Unit|Plot)\s+([A-Z0-9][A-Z0-9\s-]{0,18}?)(?=\s*[·(↔,]|$)/i)
    : null;
  const unitVal = String(metaUnit || unitFallbackMatch?.[1] || '').trim();
  const blockVal = String(meta.block || '').trim();

  const dealParts: string[] = [];
  if (meta.dealCode) dealParts.push(`#${meta.dealCode}`);
  if (unitVal) dealParts.push(`Unit ${unitVal}${blockVal && !unitVal.includes(blockVal) ? ` (${blockVal})` : ''}`);
  if (meta.projectName) dealParts.push(String(meta.projectName));
  if (meta.priceText) dealParts.push(String(meta.priceText));

  return {
    category,
    cleanTitle: cleanTitle || 'Alert',
    cleanMessage: cleanMessage || rawMessage,
    matchPercent: matchPercent != null ? Math.min(100, Math.round(Number(matchPercent))) : null,
    leadId: meta.leadId ? String(meta.leadId) : (String(meta.entityType || '').toLowerCase() === 'lead' && meta.entityId ? String(meta.entityId) : null),
    leadName,
    leadMobile,
    dealId: meta.dealId ? String(meta.dealId) : (String(meta.entityType || '').toLowerCase() === 'deal' && meta.entityId ? String(meta.entityId) : null),
    dealSummary: dealParts.join(' · '),
    extraCount: Number(meta.additionalMatchesCount || 0),
  };
}

export function resolveMobileNotificationRoute(notification: any): { pathname: string; params?: Record<string, string> } | null {
  const meta = notification?.metadata && typeof notification.metadata === 'object' ? notification.metadata : {};
  if (meta.entityId && meta.entityType) {
    const type = String(meta.entityType).toLowerCase();
    const id = String(meta.entityId);
    if (type === 'lead') return { pathname: '/lead-detail', params: { id } };
    if (type === 'contact') return { pathname: '/contact-detail', params: { id } };
    if (type === 'deal') return { pathname: '/deal-detail', params: { id } };
    if (type === 'inventory') return { pathname: '/inventory-detail', params: { id } };
    if (type === 'activity') return { pathname: `/activity/${id}` };
  }

  if (typeof notification?.link === 'string' && notification.link.trim()) {
    const pathOnly = notification.link.split('?')[0].replace(/\/+$/, '');
    const lower = pathOnly.toLowerCase();
    const lastSeg = pathOnly.split('/').filter(Boolean).pop() || '';

    if (lower.startsWith('/leads')) {
      return lastSeg && lastSeg.toLowerCase() !== 'leads' && lastSeg.toLowerCase() !== 'match'
        ? { pathname: '/lead-detail', params: { id: lastSeg } }
        : { pathname: '/(tabs)/leads' };
    }
    if (lower.startsWith('/deals')) {
      return lastSeg && lastSeg.toLowerCase() !== 'deals'
        ? { pathname: '/deal-detail', params: { id: lastSeg } }
        : { pathname: '/(tabs)/deals' };
    }
    if (lower.startsWith('/inventory')) {
      return lastSeg && lastSeg.toLowerCase() !== 'inventory'
        ? { pathname: '/inventory-detail', params: { id: lastSeg } }
        : { pathname: '/(tabs)/inventory' };
    }
    if (lower.startsWith('/contacts')) {
      return lastSeg && lastSeg.toLowerCase() !== 'contacts'
        ? { pathname: '/contact-detail', params: { id: lastSeg } }
        : { pathname: '/(tabs)/contacts' };
    }
    if (lower.startsWith('/activities')) {
      return lastSeg && lastSeg.toLowerCase() !== 'activities'
        ? { pathname: `/activity/${lastSeg}` }
        : { pathname: '/(tabs)/activities' };
    }
  }

  if (meta.dealId) return { pathname: '/deal-detail', params: { id: String(meta.dealId) } };
  if (meta.leadId) return { pathname: '/lead-detail', params: { id: String(meta.leadId) } };
  return null;
}
