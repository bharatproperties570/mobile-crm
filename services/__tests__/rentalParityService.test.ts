import api from '../api';
import {
  activateRentalTenancy,
  approveRentalOwnerStatement,
  approveRentalSettlement,
  compareRentalProperties,
  createRentalAgreement,
  createRentalPoliceVerification,
  createRentalSettlement,
  createRentalTenancyBooking,
  createRentalVisitBatch,
  decideRentalPoliceVerification,
  disburseRentalSettlement,
  generateRentObligations,
  generateRentalOwnerStatement,
  getAvailableRentalRms,
  getRentalAgreements,
  getRentalOwnerStatements,
  getRentalPoliceVerifications,
  getRentalSettlementEligibility,
  getRentalSettlements,
  getRentalTenancyLedger,
  getRentalTenantLeads,
  matchPropertiesForTenantLead,
  rejectRentalSettlement,
  removeShortlistedRentalProperty,
  reviewRentalKycCaseDecision,
  searchRentalProperties,
  settleMaintenanceVendorPayable,
  shortlistRentalProperty,
  submitRentalPoliceVerification,
  terminateRentalTenancy,
  transitionRentalAgreement,
} from '../rentalField.service';

jest.mock('../api', () => ({
  __esModule: true,
  default: {
    get: jest.fn(),
    post: jest.fn(),
    put: jest.fn(),
    delete: jest.fn(),
    request: jest.fn(),
  },
}));

describe('Mobile Rental Full Parity Service Contracts', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('routes Search, Match, Compare, Shortlist and Visit Batch calls to canonical Rental endpoints', async () => {
    (api.get as jest.Mock)
      .mockResolvedValueOnce({ data: { data: [{ propertyId: 'p1' }] } })
      .mockResolvedValueOnce({ data: { data: [{ _id: 'l1' }] } })
      .mockResolvedValueOnce({ data: { data: { matches: [{ propertyId: 'p1' }], shortlistedPropertyIds: ['p1'] } } })
      .mockResolvedValueOnce({ data: { data: [{ propertyId: 'p1' }, { propertyId: 'p2' }] } })
      .mockResolvedValueOnce({ data: { data: [{ _id: 'rm1' }] } });
    (api.post as jest.Mock)
      .mockResolvedValueOnce({ data: { data: { ok: true } } })
      .mockResolvedValueOnce({ data: { data: { batchNumber: 'VB-01' } } });
    (api.delete as jest.Mock).mockResolvedValueOnce({ data: { data: { ok: true } } });

    expect(await searchRentalProperties({ city: 'Gurugram' })).toHaveLength(1);
    expect(api.get).toHaveBeenCalledWith('/rental/search', { params: { city: 'Gurugram' } });

    expect(await getRentalTenantLeads({ limit: 20 })).toHaveLength(1);
    expect(api.get).toHaveBeenCalledWith('/rental/tenant-leads', { params: { limit: 20 } });

    const matchRes = await matchPropertiesForTenantLead('lead/1');
    expect(matchRes.shortlistedPropertyIds).toEqual(['p1']);
    expect(api.get).toHaveBeenCalledWith('/rental/match/lead/lead%2F1');

    expect(await compareRentalProperties(['p1', 'p2'])).toHaveLength(2);
    expect(api.get).toHaveBeenCalledWith('/rental/compare', { params: { ids: 'p1,p2' } });

    expect(await getAvailableRentalRms()).toHaveLength(1);
    expect(api.get).toHaveBeenCalledWith('/rental/visit-batches/rms');

    await shortlistRentalProperty('l1', 'p1', 'Priority');
    expect(api.post).toHaveBeenCalledWith('/rental/shortlist/l1', { propertyId: 'p1', notes: 'Priority' });

    await removeShortlistedRentalProperty('l1', 'p1');
    expect(api.delete).toHaveBeenCalledWith('/rental/shortlist/l1/p1');

    const batch = await createRentalVisitBatch({
      tenantLeadId: 'l1',
      scheduledDate: '2027-01-05',
      propertyIds: ['p1', 'p2', 'p3'],
      optimizeRoute: true,
    });
    expect(batch.batchNumber).toBe('VB-01');
    expect(api.post).toHaveBeenCalledWith(
      '/rental/visit-batches',
      expect.objectContaining({ tenantLeadId: 'l1', propertyIds: ['p1', 'p2', 'p3'] })
    );
  });

  it('routes Tenancy booking, activation, termination, trial balance ledger, and rent cycle endpoints', async () => {
    (api.post as jest.Mock).mockResolvedValue({ data: { data: { ok: true } } });
    (api.get as jest.Mock).mockResolvedValue({ data: { data: { entries: [] } } });

    await createRentalTenancyBooking({ propertyId: 'p1', tenantLeadId: 'l1', monthlyRent: 45000 });
    expect(api.post).toHaveBeenCalledWith('/rental/tenancies', expect.objectContaining({ monthlyRent: 45000 }));

    await activateRentalTenancy('ten-1');
    expect(api.post).toHaveBeenCalledWith('/rental/tenancies/ten-1/activate', {});

    await terminateRentalTenancy('ten-1', { reason: 'Move-out', releaseToLive: true });
    expect(api.post).toHaveBeenCalledWith('/rental/tenancies/ten-1/terminate', { reason: 'Move-out', releaseToLive: true });

    await getRentalTenancyLedger('ten-1');
    expect(api.get).toHaveBeenCalledWith('/rental/tenancies/ten-1/ledger');

    await generateRentObligations(2);
    expect(api.post).toHaveBeenCalledWith('/rental/obligations/generate', { horizonMonths: 2 });
  });

  it('routes Maker-Checker Settlements, 2230 Vendor Payable, Owner Statements, Agreements, KYC, and HarSamay Police endpoints', async () => {
    (api.get as jest.Mock).mockResolvedValue({ data: { data: [] } });
    (api.post as jest.Mock).mockResolvedValue({ data: { data: { ok: true } } });

    await getRentalSettlements({ status: 'Pending Approval' });
    expect(api.get).toHaveBeenCalledWith('/rental/settlements', { params: { status: 'Pending Approval' } });

    await getRentalSettlementEligibility('ten-1');
    expect(api.get).toHaveBeenCalledWith('/rental/settlements/eligibility/ten-1');

    await createRentalSettlement({ tenancyId: 'ten-1', grossRentPayableAllocated: 45000 });
    expect(api.post).toHaveBeenCalledWith('/rental/settlements', expect.objectContaining({ tenancyId: 'ten-1' }));

    await approveRentalSettlement('set-1', 'Verified');
    expect(api.post).toHaveBeenCalledWith('/rental/settlements/set-1/approve', { checkerRemarks: 'Verified' });

    await rejectRentalSettlement('set-1', 'Mismatch');
    expect(api.post).toHaveBeenCalledWith('/rental/settlements/set-1/reject', { reason: 'Mismatch' });

    await disburseRentalSettlement('set-1', 'UTR999');
    expect(api.post).toHaveBeenCalledWith('/rental/settlements/set-1/disburse', { bankTransferRef: 'UTR999' });

    await settleMaintenanceVendorPayable({ tenancyId: 'ten-1', amount: 3500, vendorName: 'Urban Plumber', bankTransferRef: 'UTR-V1' });
    expect(api.post).toHaveBeenCalledWith('/rental/settlements/vendor-payable', expect.objectContaining({ amount: 3500, bankTransferRef: 'UTR-V1' }));

    await getRentalOwnerStatements({ periodKey: '2026-12' });
    expect(api.get).toHaveBeenCalledWith('/rental/statements', { params: { periodKey: '2026-12' } });

    await generateRentalOwnerStatement('ten-1', '2026-12');
    expect(api.post).toHaveBeenCalledWith('/rental/statements/generate', { tenancyId: 'ten-1', periodKey: '2026-12' });

    await approveRentalOwnerStatement('st-1');
    expect(api.post).toHaveBeenCalledWith('/rental/statements/st-1/approve', { remarks: 'Verified against RentalLedger' });

    await getRentalAgreements();
    expect(api.get).toHaveBeenCalledWith('/rental/agreements', { params: {} });

    await createRentalAgreement({ tenancyId: 'ten-1' });
    expect(api.post).toHaveBeenCalledWith('/rental/agreements', { tenancyId: 'ten-1' });

    await transitionRentalAgreement('agr-1', 'approve', {});
    expect(api.post).toHaveBeenCalledWith('/rental/agreements/agr-1/approve', {});

    await reviewRentalKycCaseDecision('kyc-1', 'Verified', 'ID OK');
    expect(api.post).toHaveBeenCalledWith('/rental/kyc/kyc-1/decision', { decision: 'Verified', reviewerRemarks: 'ID OK' });

    await getRentalPoliceVerifications();
    expect(api.get).toHaveBeenCalledWith('/rental/police-verifications', { params: {} });

    await createRentalPoliceVerification({ tenancyId: 'ten-1', policeStationName: 'Sector 50' });
    expect(api.post).toHaveBeenCalledWith('/rental/police-verifications', { tenancyId: 'ten-1', policeStationName: 'Sector 50' });

    await submitRentalPoliceVerification('pv-1', { haryanaPoliceRefNo: 'HS-2026-11' });
    expect(api.post).toHaveBeenCalledWith(
      '/rental/police-verifications/pv-1/submit',
      expect.objectContaining({ haryanaPoliceRefNo: 'HS-2026-11' })
    );

    await decideRentalPoliceVerification('pv-1', 'Rejected', 'Blur ID');
    expect(api.post).toHaveBeenCalledWith(
      '/rental/police-verifications/pv-1/decision',
      expect.objectContaining({ decision: 'Rejected', rejectionReason: 'Blur ID', followUpNotes: 'Blur ID' })
    );
  });
});
