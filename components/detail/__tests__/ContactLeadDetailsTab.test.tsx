import React from 'react';
import { render, fireEvent } from '@testing-library/react-native';
import { Linking } from 'react-native';
import { ContactLeadDetailsTab } from '../ContactLeadDetailsTab';

jest.mock('@expo/vector-icons', () => ({
  Ionicons: 'Ionicons',
}));

jest.mock('@/context/ThemeContext', () => ({
  useTheme: () => ({
    isDarkMode: false,
    theme: {
      background: '#FFFFFF',
      card: '#FFFFFF',
      border: '#E2E8F0',
      text: '#0F172A',
      textSecondary: '#475569',
      textLight: '#64748B',
      primary: '#2563EB',
    },
  }),
}));

describe('ContactLeadDetailsTab (Web CRM parity & zero-duplication)', () => {
  const lookups: Record<string, string> = {
    '64a000000000000000000001': 'WhatsApp Referral',
    '64a000000000000000000002': 'Diwali Campaign',
    '64a000000000000000000003': 'Sector 17',
    '64a000000000000000000004': 'Kurukshetra',
    '64a000000000000000000005': 'Thanesar',
    '64a000000000000000000006': 'Haryana',
    '64a000000000000000000007': 'India',
    '64a000000000000000000008': 'LinkedIn',
    '64a000000000000000000009': 'MBA',
    '64a000000000000000000010': 'Post Graduate',
    '64a000000000000000000011': 'Business',
    '64a000000000000000000012': 'Real Estate',
    '64a000000000000000000013': 'Director',
    '64a000000000000000000014': 'HDFC Bank',
    '64a000000000000000000015': 'Home Loan',
    '64a000000000000000000016': 'Salary / Business',
  };

  const getLookupValue = (_type: string, val: any) => {
    const key = typeof val === 'object' && val !== null ? val._id : String(val ?? '');
    if (lookups[key]) return lookups[key];
    if (/^[a-f0-9]{24}$/i.test(key)) return '—';
    return key || '—';
  };

  const findUser = (id: string) =>
    id === '64b000000000000000000001' ? { _id: id, fullName: 'Suraj Sharma' } : null;
  const findTeam = (id: string) =>
    id === '64c000000000000000000001' ? { _id: id, name: 'Kurukshetra Sales' } : null;

  it('renders Lead Web CRM fields without repeating Gender, Date of Birth, or Primary Mobile/Email', () => {
    const openUrlSpy = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);

    const lead = {
      _id: 'lead-1',
      mobile: '9876543210',
      email: 'primary@example.com',
      source: 'Direct',
      subSource: '64a000000000000000000001',
      campaign: '64a000000000000000000002',
      utm_source: 'meta_ads',
      utm_medium: 'cpc',
      utm_campaign: 'luxury_kkr',
      role_type: 'Investor',
      nri: true,
      tags: ['vip', 'urgent'],
      assignment: {
        assignedTo: '64b000000000000000000001',
        team: ['64c000000000000000000001'],
        visibleTo: 'Team',
      },
      createdAt: '2026-12-01T10:00:00.000Z',
      contactDetails: {
        fatherName: 'Rajesh Sharma',
        gender: 'Male',
        maritalStatus: 'Married',
        birthDate: '1988-05-14T00:00:00.000Z',
        anniversaryDate: '2016-11-22T00:00:00.000Z',
        description: 'Prefers morning site visits only.',
        phones: [
          { number: '9876543210', type: 'Personal' },
          { number: '9911223344', type: 'Work' },
        ],
        emails: [
          { address: 'primary@example.com', type: 'Personal' },
          { address: 'office@example.com', type: 'Work' },
        ],
        socialMedia: [{ platform: '64a000000000000000000008', url: 'linkedin.com/in/investor' }],
        personalAddress: {
          hNo: 'E-31',
          location: '64a000000000000000000003',
          city: '64a000000000000000000004',
          tehsil: '64a000000000000000000005',
          state: '64a000000000000000000006',
          country: '64a000000000000000000007',
          postOffice: 'Pipli PO',
          pincode: '136118',
        },
        correspondenceAddress: {
          hNo: 'SCO 14',
          city: 'Panchkula',
          state: 'Haryana',
        },
        designation: '64a000000000000000000013',
        company: 'Bharat Realty Partners',
        workOffice: 'Mohali HQ',
        professionCategory: '64a000000000000000000011',
        professionSubCategory: '64a000000000000000000012',
        educations: [{ education: '64a000000000000000000010', degree: '64a000000000000000000009', school: 'NIT Kurukshetra' }],
        incomes: [{ incomeType: '64a000000000000000000016', amount: '2400000' }],
        loans: [{ loanType: '64a000000000000000000015', bank: '64a000000000000000000014', loanAmount: '5000000' }],
      },
    };

    const { getAllByText, getByText, queryByText } = render(
      <ContactLeadDetailsTab
        record={lead}
        recordType="lead"
        getLookupValue={getLookupValue}
        findUser={findUser}
        findTeam={findTeam}
      />
    );

    // Zero duplicate fields in Details tab
    expect(getAllByText('Gender')).toHaveLength(1);
    expect(getAllByText('Date of Birth')).toHaveLength(1);
    expect(getAllByText('Assigned To')).toHaveLength(1);

    // Primary mobile/email from Hero are NOT repeated; secondary + social ARE rendered
    expect(queryByText('9876543210')).toBeNull();
    expect(getByText('9911223344')).toBeTruthy();
    expect(getByText('office@example.com')).toBeTruthy();
    fireEvent.press(getByText('LinkedIn'));
    expect(openUrlSpy).toHaveBeenCalledWith('https://linkedin.com/in/investor');

    // Web CRM completeness
    expect(getByText('Direct')).toBeTruthy();
    expect(getByText('WhatsApp Referral')).toBeTruthy();
    expect(getByText('Diwali Campaign')).toBeTruthy();
    expect(getByText('meta_ads')).toBeTruthy();
    expect(getByText('Suraj Sharma')).toBeTruthy();
    expect(getByText('Kurukshetra Sales')).toBeTruthy();
    expect(getByText('Yes (NRI)')).toBeTruthy();
    expect(getByText('E-31, Sector 17, Kurukshetra, Thanesar, Haryana, India, Pipli PO, 136118')).toBeTruthy();
    expect(getByText('SCO 14, Panchkula, Haryana')).toBeTruthy();
    expect(getByText('₹24,00,000')).toBeTruthy();
    expect(getByText('₹50,00,000 (HDFC Bank)')).toBeTruthy();
    expect(queryByText(/64a00000000000000000/)).toBeNull();

    openUrlSpy.mockRestore();
  });

  it('renders Contact Web CRM fields with Rental Portfolio and zero duplicate Assigned To', () => {
    const contact = {
      _id: 'contact-1',
      status: 'Hot Buyer',
      source: 'Website',
      assignedTo: '64b000000000000000000001',
      owner: '64b000000000000000000001',
      phones: [{ number: '9811112222', type: 'Personal' }],
      emails: [{ address: 'rohan@example.com', type: 'Personal' }],
      gender: 'Male',
    };

    const { getAllByText, getByText, queryByText } = render(
      <ContactLeadDetailsTab
        record={contact}
        recordType="contact"
        getLookupValue={getLookupValue}
        findUser={findUser}
        findTeam={findTeam}
        insightText="Consistently active contact."
        rentalSummary={{ mandatesCount: 2, tenanciesCount: 1, pendingSettlementAmount: 45000 }}
      />
    );

    expect(getAllByText('Assigned To')).toHaveLength(1);
    expect(queryByText('Owner')).toBeNull(); // identical to Assigned To -> deduplicated
    expect(queryByText('Alternate Channels & Social')).toBeNull(); // only 1 primary phone/email & no social -> skipped cleanly
    expect(getByText("Father's Name")).toBeTruthy();
    expect(getAllByText('—').length).toBeGreaterThanOrEqual(1);
    expect(getByText('Consistently active contact.')).toBeTruthy();
    expect(getByText('₹45,000')).toBeTruthy();
  });
});
