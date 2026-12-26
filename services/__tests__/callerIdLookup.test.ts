import api from '../api';
import { lookupCallerInfo } from '../contacts.service';

jest.mock('../api', () => ({
    __esModule: true,
    default: {
        get: jest.fn(),
    },
}));

describe('lookupCallerInfo — Single Unified /calls/caller-id Endpoint (Phase 1)', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    it('uses single /calls/caller-id request instead of 5 parallel module queries', async () => {
        (api.get as jest.Mock).mockResolvedValueOnce({
            data: {
                success: true,
                matched: true,
                data: {
                    name: 'Rohan Verma',
                    mobile: '+91 9876543210',
                    type: 'Deal',
                    entityId: 'deal-1',
                    budget: '₹1.25 Cr',
                    isMatched: true,
                    pendingActivityId: 'act-9',
                    contexts: {
                        Lead: { name: 'Rohan Verma', entityId: 'lead-1' },
                        Deal: { name: 'Rohan Verma', entityId: 'deal-1', budget: '₹1.25 Cr' },
                    },
                },
            },
        });

        const result = await lookupCallerInfo('+91 9876543210');
        expect(api.get).toHaveBeenCalledTimes(1);
        expect(api.get).toHaveBeenCalledWith('/calls/caller-id', {
            params: { phone: '9876543210' },
            signal: undefined,
        });
        expect(result?.type).toBe('Deal');
        expect(result?.pendingActivityId).toBe('act-9');
    });

    it('returns null cleanly when backend reports Anonymous / unmatched caller', async () => {
        (api.get as jest.Mock).mockResolvedValueOnce({
            data: {
                success: true,
                matched: false,
                data: {
                    name: 'Unknown Caller',
                    mobile: '9811112222',
                    type: 'Anonymous',
                    entityId: '',
                    isMatched: false,
                    contexts: {},
                },
            },
        });

        const result = await lookupCallerInfo('9811112222');
        expect(api.get).toHaveBeenCalledTimes(1);
        expect(result).toBeNull();
    });

    it('falls back gracefully with Indian INR formatting if older server lacks /calls/caller-id (404)', async () => {
        (api.get as jest.Mock)
            .mockRejectedValueOnce({ response: { status: 404 } })
            .mockResolvedValueOnce({ data: { data: [{ _id: 'l1', firstName: 'Karan', budgetMax: 4500000 }] } }) // /leads
            .mockResolvedValueOnce({ data: { data: [] } }) // /deals
            .mockResolvedValueOnce({ data: { data: [] } }) // /inventory
            .mockResolvedValueOnce({ data: { data: [] } }) // /contacts
            .mockResolvedValueOnce({ data: { data: [] } }); // /activities

        const result = await lookupCallerInfo('9876500000');
        expect(result?.name).toBe('Karan');
        expect(result?.budget).toBe('₹45.00L');
    });
});
