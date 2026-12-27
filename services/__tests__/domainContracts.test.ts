import api from '../api';
import {
  convertEmailToLead,
  getConversationMessages,
  getOAuthUrl,
  markAiConversationRead,
  updateAiConversationStatus,
} from '../communication.service';
import { marketingService } from '../marketing.service';
import {
  enrollLeadInSequence,
  getLeadEnrollments,
  getLeadSequences,
  unenrollLeadFromSequence,
} from '../sequences.service';
import { updateDealStage } from '../stageEngine.service';

jest.mock('../api', () => ({
  __esModule: true,
  default: {
    get: jest.fn(),
    post: jest.fn(),
    put: jest.fn(),
    patch: jest.fn(),
  },
}));

describe('Aligned Domain & Backend Contract Services (M2/M6/M8)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('StageEngine: updateDealStage targets PUT /deals/:id', async () => {
    (api.put as jest.Mock).mockResolvedValueOnce({ data: { success: true } });
    const res = await updateDealStage('deal-1', 'Negotiation', { reason: 'Client agreed' });

    expect(api.put).toHaveBeenCalledWith('/deals/deal-1', {
      stage: 'Negotiation',
      remarks: 'Client agreed',
    });
    expect(res.success).toBe(true);
  });

  it('Communication: targets PATCH /conversations/:id/status, encodeURIComponent email uid, and /email/oauth/url', async () => {
    (api.patch as jest.Mock).mockResolvedValue({ data: { success: true } });
    (api.post as jest.Mock).mockResolvedValue({ data: { success: true } });
    (api.get as jest.Mock).mockResolvedValue({ data: { success: true, data: 'https://oauth.url' } });

    await updateAiConversationStatus('conv-1', 'closed');
    expect(api.patch).toHaveBeenCalledWith('/conversations/conv-1/status', { status: 'closed' });

    await markAiConversationRead('conv-1');
    expect(api.patch).toHaveBeenCalledWith('/conversations/conv-1/read');

    await getConversationMessages('conv-1');
    expect(api.get).toHaveBeenCalledWith('/conversations/conv-1/messages');

    await convertEmailToLead('uid/123');
    expect(api.post).toHaveBeenCalledWith('/email/convert-to-lead/uid%2F123');

    const oauth = await getOAuthUrl();
    expect(api.get).toHaveBeenCalledWith('/email/oauth/url');
    expect(oauth.data).toBe('https://oauth.url');
  });

  it('Marketing: targets real endpoints and never fabricates success on failure', async () => {
    (api.get as jest.Mock).mockRejectedValueOnce({ response: { data: { error: 'Down' } } });
    const status = await marketingService.getAutoPilotStatus();
    expect(api.get).toHaveBeenCalledWith('/marketing/autopilot-config');
    expect(status.success).toBe(false);

    (api.post as jest.Mock).mockRejectedValueOnce({ response: { data: { message: 'Unavailable' } } });
    const visual = await marketingService.generateDesignerMedia({ type: 'image' });
    expect(api.post).toHaveBeenCalledWith('/marketing/generate-visual', { type: 'image' });
    expect(visual.success).toBe(false);
  });

  it('Sequences: queries /automations/sequences* and calls real unenroll endpoint with honest error propagation', async () => {
    (api.get as jest.Mock)
      .mockResolvedValueOnce({ data: { success: true, data: [{ _id: 'seq-real-1', name: 'Nurture', active: true, module: 'leads', steps: [] }] } })
      .mockResolvedValueOnce({ data: { success: true, data: [{ _id: 'enr-1', sequenceId: 'seq-real-1', entityId: 'lead-1', status: 'active' }] } });

    const seqs = await getLeadSequences();
    expect(api.get).toHaveBeenCalledWith('/automations/sequences');
    expect(seqs[0].id).toBe('seq-real-1');

    const enrollments = await getLeadEnrollments('lead-1');
    expect(api.get).toHaveBeenCalledWith('/automations/sequences/enrollments/lead-1');
    expect(enrollments[0].sequenceId).toBe('seq-real-1');

    (api.post as jest.Mock).mockResolvedValueOnce({ data: { success: true } });
    const enrolled = await enrollLeadInSequence('lead-1', 'seq-real-1');
    expect(api.post).toHaveBeenCalledWith('/automations/sequences/seq-real-1/enroll', {
      entityId: 'lead-1',
      module: 'leads',
    });
    expect(enrolled.success).toBe(true);

    (api.post as jest.Mock).mockResolvedValueOnce({ data: { success: true, message: 'Lead unenrolled' } });
    const stopRes = await unenrollLeadFromSequence('lead-1', 'seq-real-1');
    expect(api.post).toHaveBeenCalledWith('/automations/sequences/seq-real-1/unenroll', {
      entityId: 'lead-1',
    });
    expect(stopRes.success).toBe(true);

    (api.post as jest.Mock).mockRejectedValueOnce({ response: { data: { error: 'Enrollment not found' } } });
    const stopErr = await unenrollLeadFromSequence('lead-1', 'seq-real-1');
    expect(stopErr.success).toBe(false);
    expect(stopErr.error).toContain('Enrollment not found');
  });
});
