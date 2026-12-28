import React, { useState, useEffect, useCallback } from 'react';
import { Modal, View, Text, TouchableOpacity, ScrollView, TextInput, KeyboardAvoidingView, Platform, ActivityIndicator, StyleSheet, Dimensions } from 'react-native';
import { useTheme } from '@/context/ThemeContext';
import api from '@/services/api';
import { recordBookingPayment, uploadPaymentReceipt } from '@/services/bookings.service';
import { printBookingDocument } from '@/utils/bookingPrint';
import * as DocumentPicker from 'expo-document-picker';
import toast from 'react-native-toast-message';
import { Ionicons } from '@expo/vector-icons';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const isTablet = SCREEN_WIDTH >= 768;

const fmt = (n: any) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(n || 0);

export default function PaymentScheduleDrawer({ booking, visible, onClose, onUpdate }: { booking?: any, visible?: any, onClose?: any, onUpdate?: any }) {
  const { theme, isDarkMode } = useTheme();
  const isDark = Boolean(isDarkMode) || theme?.background === '#121212' || theme?.background === '#0F172A';
  const pageBg = isDark ? (theme?.background || '#121212') : '#F8FAFC';
  const cardBg = isDark ? (theme?.card || '#181818') : '#FFFFFF';
  const cardBorder = isDark ? 'rgba(255, 255, 255, 0.10)' : '#E2E8F0';
  const inputBg = isDark ? (theme?.inputBg || '#282828') : '#F8FAFC';
  const primaryText = isDark ? (theme?.text || '#FFFFFF') : '#0F172A';
  const mutedText = isDark ? (theme?.textMuted || theme?.textLight || '#94A3B8') : (theme?.textLight || theme?.textMuted || '#64748B');
  const accentBlue = isDark ? '#60A5FA' : '#2563EB';

  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<any>(null);
  const [activeTab, setActiveTab] = useState('schedule');
  const [saving, setSaving] = useState(false);

  const [commissionForm, setCommissionForm] = useState({
      sellerCommissionPercent: '', buyerCommissionPercent: '',
      totalCommission: '', commissionReceived: '', channelPartnerCommissionReceived: ''
  });

  const [scheduleRows, setScheduleRows] = useState<any[]>([]);
  const [payModalIdx, setPayModalIdx] = useState<number | null>(null);
  const [payAmt, setPayAmt] = useState('');
  const [payMode, setPayMode] = useState<'UPI' | 'RTGS' | 'Cheque' | 'Cash'>('UPI');
  const [payRef, setPayRef] = useState('');
  const [receiptFile, setReceiptFile] = useState<{ uri: string; name: string; mimeType: string } | null>(null);
  const [recordingPay, setRecordingPay] = useState(false);

  const fetchFull = useCallback(async () => {
    if (!booking?._id) return;
    setLoading(true);
    try {
      const res = await api.get(`/bookings/${booking._id}`);
      if (res.data?.success) {
        const bd = res.data.data;
        setData(bd);

        const dealVal = bd?.totalDealAmount || bd?.financials?.dealValue || 0;
        const sPct = bd?.sellerBrokeragePercent ?? bd?.financials?.commissionSeller ?? 1;
        const bPct = bd?.buyerBrokeragePercent ?? bd?.financials?.commissionBuyer ?? 1;
        const totalComm = bd?.totalCommissionAmount ?? bd?.financials?.totalCommission ?? Math.round(dealVal * ((Number(sPct) + Number(bPct)) / 100));

        setCommissionForm({
          sellerCommissionPercent: String(sPct),
          buyerCommissionPercent: String(bPct),
          totalCommission: String(totalComm),
          commissionReceived: String(bd.commissionReceived || '0'),
          channelPartnerCommissionReceived: String(bd.channelPartnerCommissionReceived || '0')
        });

        if (bd.paymentSchedule?.length) {
            setScheduleRows(bd.paymentSchedule.map((row: any) => ({
              ...row,
              dueDate: row?.dueDate ? String(row.dueDate).slice(0, 10) : '',
            })));
        } else {
          setScheduleRows([
            { id: '1', label: 'Token Amount', dueDate: (bd?.bookingDate || bd?.dealDate)?.split?.('T')[0] || new Date().toISOString().split('T')[0], dueAmount: Math.round(dealVal * 0.05), status: 'Pending', paidAmount: 0 },
            { id: '2', label: 'Agreement Execution', dueDate: '', dueAmount: Math.round(dealVal * 0.15), status: 'Pending', paidAmount: 0 },
            { id: '3', label: 'First Installment', dueDate: '', dueAmount: Math.round(dealVal * 0.30), status: 'Pending', paidAmount: 0 },
            { id: '4', label: 'Final Settlement', dueDate: '', dueAmount: Math.round(dealVal * 0.50), status: 'Pending', paidAmount: 0 },
          ]);
        }
      }
    } catch (e) {
      console.error('Failed to load booking details', e);
      toast.show({ type: 'error', text1: 'Unable to load details' });
    } finally {
      setLoading(false);
    }
  }, [booking]);

  useEffect(() => {
    if (visible) fetchFull();
  }, [visible, fetchFull]);

  const submitCommission = async () => {
    if (!booking?._id) return;
    setSaving(true);
    try {
      const dealVal = Number(data?.totalDealAmount || data?.financials?.dealValue || 0);
      const sPct = Number(commissionForm.sellerCommissionPercent) || 0;
      const bPct = Number(commissionForm.buyerCommissionPercent) || 0;
      const sAmt = Math.round((dealVal * sPct) / 100);
      const bAmt = Math.round((dealVal * bPct) / 100);
      const totalComm = Number(commissionForm.totalCommission) || (sAmt + bAmt);

      await api.patch(`/bookings/${booking._id}/commission`, {
        sellerBrokeragePercent: sPct,
        buyerBrokeragePercent: bPct,
        sellerBrokerageAmount: sAmt,
        buyerBrokerageAmount: bAmt,
        totalCommissionAmount: totalComm,
        commissionReceived: Number(commissionForm.commissionReceived) || 0,
        channelPartnerCommissionReceived: Number(commissionForm.channelPartnerCommissionReceived) || 0,
      });
      toast.show({ type: 'success', text1: 'Commission details updated' });
      await fetchFull();
      onUpdate?.();
    } catch (e) {
      toast.show({ type: 'error', text1: 'Failed to update commission' });
    } finally { setSaving(false); }
  };

  const submitSchedule = async () => {
    if (!booking?._id) return;
    if (scheduleRows.some(r => !r.label || !r.dueAmount)) {
      toast.show({ type: 'error', text1: 'Complete all schedule rows' });
      return;
    }
    setSaving(true);
    try {
      await api.post(`/bookings/${booking._id}/payment-schedule`, { schedule: scheduleRows });
      toast.show({ type: 'success', text1: 'Payment Schedule saved' });
      await fetchFull();
      onUpdate?.();
    } catch (e) {
      toast.show({ type: 'error', text1: 'Failed to save schedule' });
    } finally { setSaving(false); }
  };

  const handleMarkPaid = (idx: number) => {
      setPayModalIdx(idx);
      setPayAmt(String(Math.max(0, (scheduleRows[idx]?.dueAmount || 0) - (scheduleRows[idx]?.paidAmount || 0)) || scheduleRows[idx]?.dueAmount || ''));
      setPayMode('UPI');
      setPayRef('');
      setReceiptFile(null);
  };

  const handlePickReceipt = async () => {
      try {
          const res = await DocumentPicker.getDocumentAsync({
              type: ['image/*', 'application/pdf'],
              copyToCacheDirectory: true,
          });
          if (!res.canceled && res.assets?.[0]) {
              const f = res.assets[0];
              setReceiptFile({ uri: f.uri, name: f.name || 'receipt.jpg', mimeType: f.mimeType || 'image/jpeg' });
          }
      } catch {
          toast.show({ type: 'error', text1: 'Could not select receipt file' });
      }
  };

  const handleConfirmRecordPayment = async () => {
      if (payModalIdx === null || !booking?._id) return;
      const idx = payModalIdx;
      const amt = Number(payAmt);
      if (isNaN(amt) || amt <= 0) {
          toast.show({ type: 'error', text1: 'Enter a valid payment amount' });
          return;
      }
      setRecordingPay(true);
      try {
          const targetRow = scheduleRows[idx];
          const isValidScheduleId = targetRow?._id && /^[a-f0-9]{24}$/i.test(String(targetRow._id));
          const res = await recordBookingPayment(booking._id, {
              ...(isValidScheduleId ? { scheduleItemId: String(targetRow._id) } : {}),
              label: targetRow?.label || 'Installment',
              dueAmount: Number(targetRow?.dueAmount) || amt,
              dueDate: targetRow?.dueDate || undefined,
              paidAmount: amt,
              paymentMode: payMode,
              paymentPurpose: targetRow?.label || 'Installment',
              referenceNo: payRef.trim() || undefined,
              paidDate: new Date().toISOString().split('T')[0],
          });
          const existingIds = new Set(scheduleRows.map((r: any) => String(r?._id || '')).filter(Boolean));
          const updatedSchedule = res?.data?.paymentSchedule || [];
          const matchedNewRow = updatedSchedule.find((s: any) => s?._id && !existingIds.has(String(s._id)));
          const createdPayId =
              (isValidScheduleId ? String(targetRow._id) : undefined) ||
              matchedNewRow?._id ||
              res?.paymentId ||
              updatedSchedule?.[updatedSchedule.length - 1]?._id;

          let receiptWarn = false;
          if (receiptFile && createdPayId) {
              try {
                  await uploadPaymentReceipt(booking._id, String(createdPayId), receiptFile.uri, receiptFile.name, receiptFile.mimeType);
              } catch {
                  receiptWarn = true;
              }
          }
          setScheduleRows(prev => {
              const newRows = [...prev];
              newRows[idx].paidAmount = (newRows[idx].paidAmount || 0) + amt;
              newRows[idx].status = newRows[idx].paidAmount >= newRows[idx].dueAmount ? 'Paid' : 'Partial';
              return newRows;
          });
          setPayModalIdx(null);
          toast.show({
              type: receiptWarn ? 'info' : 'success',
              text1: receiptWarn ? 'Payment recorded (receipt upload pending)' : 'Payment recorded'
          });
          await fetchFull();
          onUpdate?.();
      } catch (err: any) {
          toast.show({ type: 'error', text1: err?.response?.data?.message || 'Failed to record payment' });
      } finally {
          setRecordingPay(false);
      }
  };

  const handleGenerateReceipt = async () => {
      if (!booking?._id) {
          toast.show({ type: 'error', text1: 'Booking reference missing' });
          return;
      }
      await printBookingDocument(String(booking._id), 'Token Receipt');
  };

  const handleSaveAndClose = async () => {
    if (activeTab === 'commission') await submitCommission();
    else if (activeTab === 'schedule') await submitSchedule();
    onClose();
  };

  const renderSchedule = () => (
    <View style={{ flex: 1, padding: 16 }}>
      <ScrollView showsVerticalScrollIndicator={false}>
        {scheduleRows.map((row, idx) => {
            const isPaid = row.status === 'Paid';
            const isPartial = row.status === 'Partial' || row.status === 'Partially Paid';
            const statusColor = isPaid ? '#10B981' : isPartial ? '#F59E0B' : '#EF4444';
            return (
              <View key={idx} style={[styles.card, { backgroundColor: cardBg, borderColor: cardBorder }]}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: 10 }}>
                    <TextInput
                      style={[styles.inputSmall, { flex: 1, color: primaryText, borderColor: cardBorder, backgroundColor: inputBg }]}
                      placeholder="Label (e.g. Token)"
                      placeholderTextColor={mutedText}
                      value={row.label}
                      onChangeText={txt => setScheduleRows(prev => prev.map((r,i)=> i===idx?{...r,label:txt}:r))}
                    />
                    <View style={[styles.statusBadge, { backgroundColor: statusColor + (isDark ? '22' : '15'), borderColor: statusColor + '35', borderWidth: 1 }]}>
                        <Text style={{ color: statusColor, fontSize: 10, fontWeight: '800' }}>{row.status.toUpperCase()}</Text>
                    </View>
                </View>

                <View style={{ flexDirection: 'row', gap: 10, marginBottom: 12 }}>
                    <View style={{ flex: 1 }}>
                        <Text style={[styles.label, { color: mutedText }]}>Due Amount</Text>
                        <TextInput
                          style={[styles.inputSmall, { color: primaryText, borderColor: cardBorder, backgroundColor: inputBg }]}
                          keyboardType="numeric"
                          value={String(row.dueAmount)}
                          onChangeText={txt => setScheduleRows(prev => prev.map((r,i)=> i===idx?{...r,dueAmount: Number(txt)}:r))}
                        />
                    </View>
                    <View style={{ flex: 1 }}>
                        <Text style={[styles.label, { color: mutedText }]}>Due Date</Text>
                        <TextInput
                          style={[styles.inputSmall, { color: primaryText, borderColor: cardBorder, backgroundColor: inputBg }]}
                          placeholder="YYYY-MM-DD"
                          placeholderTextColor={mutedText}
                          value={row.dueDate}
                          onChangeText={txt => setScheduleRows(prev => prev.map((r,i)=> i===idx?{...r,dueDate: txt}:r))}
                        />
                    </View>
                </View>

                {row.paidAmount > 0 && (
                    <Text style={{ color: isDark ? '#34D399' : '#10B981', fontSize: 12, fontWeight: '700', marginBottom: 10 }}>
                        ✓ Received: {fmt(row.paidAmount)}
                    </Text>
                )}

                <View style={{ flexDirection: 'row', gap: 10, justifyContent: 'flex-end' }}>
                    {(isPaid || isPartial) && (
                        <TouchableOpacity
                          onPress={() => handleGenerateReceipt()}
                          style={[styles.actionBtn, { backgroundColor: isDark ? 'rgba(37, 99, 235, 0.18)' : '#EFF6FF', borderColor: isDark ? 'rgba(96, 165, 250, 0.3)' : '#DBEAFE', borderWidth: 1 }]}
                        >
                            <Ionicons name="document-text" size={14} color={accentBlue} />
                            <Text style={{ color: accentBlue, fontSize: 12, fontWeight: '700', marginLeft: 4 }}>Receipt</Text>
                        </TouchableOpacity>
                    )}
                    {!isPaid && (
                        <TouchableOpacity onPress={() => handleMarkPaid(idx)} style={[styles.actionBtn, { backgroundColor: '#10B981' }]}>
                            <Ionicons name="checkmark-circle" size={14} color="#fff" />
                            <Text style={{ color: '#fff', fontSize: 12, fontWeight: '700', marginLeft: 4 }}>Mark Paid</Text>
                        </TouchableOpacity>
                    )}
                </View>
              </View>
            )
        })}
      </ScrollView>
      <TouchableOpacity onPress={submitSchedule} style={styles.saveBtn} disabled={saving}>
        <Text style={styles.saveBtnText}>{saving ? 'Saving...' : 'Save Schedule'}</Text>
      </TouchableOpacity>
    </View>
  );

  const renderCommission = () => {
      const dealVal = data?.totalDealAmount || data?.financials?.dealValue || 0;
      const totalC = Number(commissionForm.totalCommission) || 0;
      const received = Number(commissionForm.commissionReceived) || 0;
      const pending = totalC - received;
      const progress = totalC > 0 ? (received / totalC) * 100 : 0;

      return (
        <View style={{ flex: 1, padding: 16 }}>
          <ScrollView showsVerticalScrollIndicator={false}>
              <View style={[styles.card, { backgroundColor: cardBg, borderColor: cardBorder }]}>
                  <Text style={[styles.sectionTitle, { color: mutedText }]}>COMMISSION OVERVIEW</Text>

                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 14 }}>
                      <View>
                          <Text style={{ color: mutedText, fontSize: 12, fontWeight: '600' }}>Deal Value</Text>
                          <Text style={{ color: primaryText, fontSize: 16, fontWeight: '800', marginTop: 2 }}>{fmt(dealVal)}</Text>
                      </View>
                      <View style={{ alignItems: 'flex-end' }}>
                          <Text style={{ color: mutedText, fontSize: 12, fontWeight: '600' }}>Total Commission</Text>
                          <Text style={{ color: accentBlue, fontSize: 16, fontWeight: '800', marginTop: 2 }}>{fmt(totalC)}</Text>
                      </View>
                  </View>

                  <View style={[styles.progressBarBg, { backgroundColor: isDark ? 'rgba(255,255,255,0.10)' : '#E2E8F0' }]}>
                      <View style={[styles.progressBarFill, { width: `${Math.min(progress, 100)}%` }]} />
                  </View>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 8 }}>
                      <Text style={{ color: isDark ? '#34D399' : '#10B981', fontSize: 12, fontWeight: '700' }}>Received: {fmt(received)}</Text>
                      <Text style={{ color: isDark ? '#F87171' : '#EF4444', fontSize: 12, fontWeight: '700' }}>Pending: {fmt(pending)}</Text>
                  </View>
              </View>

              <View style={[styles.card, { backgroundColor: cardBg, borderColor: cardBorder }]}>
                <Text style={[styles.sectionTitle, { color: mutedText }]}>COMMISSION SPLIT (%)</Text>
                <View style={{ flexDirection: 'row', gap: 12, marginBottom: 16 }}>
                    <View style={{ flex: 1 }}>
                        <Text style={[styles.label, { color: mutedText }]}>Seller %</Text>
                        <TextInput style={[styles.input, { color: primaryText, borderColor: cardBorder, backgroundColor: inputBg }]} keyboardType="numeric" value={commissionForm.sellerCommissionPercent} onChangeText={v => setCommissionForm(p => ({...p, sellerCommissionPercent: v}))} />
                    </View>
                    <View style={{ flex: 1 }}>
                        <Text style={[styles.label, { color: mutedText }]}>Buyer %</Text>
                        <TextInput style={[styles.input, { color: primaryText, borderColor: cardBorder, backgroundColor: inputBg }]} keyboardType="numeric" value={commissionForm.buyerCommissionPercent} onChangeText={v => setCommissionForm(p => ({...p, buyerCommissionPercent: v}))} />
                    </View>
                </View>

                <Text style={[styles.sectionTitle, { color: mutedText }]}>RECORD COLLECTION</Text>
                <View style={{ marginBottom: 14 }}>
                    <Text style={[styles.label, { color: mutedText }]}>Commission Received (₹)</Text>
                    <TextInput style={[styles.input, { color: primaryText, borderColor: cardBorder, backgroundColor: inputBg }]} keyboardType="numeric" value={commissionForm.commissionReceived} onChangeText={v => setCommissionForm(p => ({...p, commissionReceived: v}))} />
                </View>
                <View>
                    <Text style={[styles.label, { color: mutedText }]}>CP Payout Done (₹)</Text>
                    <TextInput style={[styles.input, { color: primaryText, borderColor: cardBorder, backgroundColor: inputBg }]} keyboardType="numeric" value={commissionForm.channelPartnerCommissionReceived} onChangeText={v => setCommissionForm(p => ({...p, channelPartnerCommissionReceived: v}))} />
                </View>
              </View>
          </ScrollView>

          <TouchableOpacity onPress={submitCommission} style={styles.saveBtn} disabled={saving}>
            <Text style={styles.saveBtnText}>{saving ? 'Saving...' : 'Update Commission Data'}</Text>
          </TouchableOpacity>
        </View>
      );
  }

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.modalContainer}>
        <View style={[styles.modalContent, { backgroundColor: pageBg, height: isTablet ? '90%' : '85%', borderColor: cardBorder, borderTopWidth: isDark ? 1 : 0 }]}>
          <View style={[styles.header, { backgroundColor: isDark ? '#2563EB24' : '#2563EB15', borderBottomWidth: 1, borderBottomColor: '#2563EB30' }]}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 }}>
              <View style={[styles.headerIconBox, { backgroundColor: '#2563EB' + (isDark ? '30' : '20') }]}>
                <Ionicons name="receipt-outline" size={20} color="#2563EB" />
              </View>
              <Text style={[styles.headerTitle, { color: primaryText }]} numberOfLines={1}>{booking?.customer?.buyer?.name || 'Booking Financials'}</Text>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <TouchableOpacity onPress={handleSaveAndClose} style={styles.doneBtn}>
                <Text style={styles.doneBtnText}>Done</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={onClose} style={[styles.closeBtn, { backgroundColor: '#2563EB20' }]}>
                <Ionicons name="close" size={20} color="#2563EB" />
              </TouchableOpacity>
            </View>
          </View>

          <View style={[styles.tabBar, { backgroundColor: cardBg, borderBottomColor: cardBorder }]}>
            {['schedule', 'commission'].map(tab => (
              <TouchableOpacity key={tab} onPress={() => setActiveTab(tab)} style={[styles.tabItem, activeTab===tab && { borderBottomColor: accentBlue, borderBottomWidth: 3 }]}>
                <Text style={{ color: activeTab===tab ? accentBlue : mutedText, fontWeight: activeTab===tab ? '800':'600', fontSize: 14 }}>
                    {tab === 'schedule' ? 'Payment Schedule' : 'Commission Tracker'}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          {loading ? <ActivityIndicator size="large" color={accentBlue} style={{ marginTop: 40 }} /> : null}

          {!loading && (
            <>
              {activeTab === 'schedule' && renderSchedule()}
              {activeTab === 'commission' && renderCommission()}
            </>
          )}

          {/* Cross-Platform Record Payment + Receipt Modal (iOS, Android & Web) */}
          <Modal visible={payModalIdx !== null} transparent animationType="fade" onRequestClose={() => setPayModalIdx(null)}>
            <View style={{ flex: 1, backgroundColor: 'rgba(11,30,61,0.65)', justifyContent: 'center', padding: 20 }}>
              <View style={{ backgroundColor: cardBg, borderRadius: 20, padding: 18, borderWidth: 1, borderColor: cardBorder }}>
                <Text style={{ fontSize: 16, fontWeight: '800', color: primaryText, marginBottom: 4 }}>
                  Record Payment ({payModalIdx !== null ? scheduleRows[payModalIdx]?.label : ''})
                </Text>
                <Text style={{ fontSize: 12, color: mutedText, marginBottom: 12 }}>Supports UPI, RTGS, Cheque, Cash & Receipt Attachment</Text>

                <Text style={[styles.label, { color: mutedText }]}>Amount Received (₹)</Text>
                <TextInput
                  style={[styles.inputSmall, { color: primaryText, borderColor: cardBorder, backgroundColor: inputBg, marginBottom: 10 }]}
                  keyboardType="numeric"
                  value={payAmt}
                  onChangeText={setPayAmt}
                />

                <Text style={[styles.label, { color: mutedText }]}>Payment Mode</Text>
                <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
                  {(['UPI', 'RTGS', 'Cheque', 'Cash'] as const).map(mode => (
                    <TouchableOpacity
                      key={mode}
                      onPress={() => setPayMode(mode)}
                      style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, backgroundColor: payMode === mode ? '#2563EB' : inputBg, borderWidth: 1, borderColor: payMode === mode ? '#2563EB' : cardBorder }}
                    >
                      <Text style={{ fontSize: 12, fontWeight: '700', color: payMode === mode ? '#FFFFFF' : primaryText }}>{mode}</Text>
                    </TouchableOpacity>
                  ))}
                </View>

                <Text style={[styles.label, { color: mutedText }]}>UTR / Cheque Ref (Optional)</Text>
                <TextInput
                  style={[styles.inputSmall, { color: primaryText, borderColor: cardBorder, backgroundColor: inputBg, marginBottom: 10 }]}
                  placeholder="Reference number"
                  placeholderTextColor={mutedText}
                  value={payRef}
                  onChangeText={setPayRef}
                />

                <TouchableOpacity
                  onPress={handlePickReceipt}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderRadius: 10, backgroundColor: inputBg, borderWidth: 1, borderColor: cardBorder, marginBottom: 14 }}
                >
                  <Ionicons name="receipt-outline" size={16} color={accentBlue} />
                  <Text style={{ fontSize: 12, fontWeight: '700', color: primaryText, flex: 1 }} numberOfLines={1}>
                    {receiptFile ? `Receipt: ${receiptFile.name}` : 'Attach Payment Receipt (Photo / PDF)'}
                  </Text>
                </TouchableOpacity>

                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <TouchableOpacity
                    onPress={() => setPayModalIdx(null)}
                    style={{ flex: 1, paddingVertical: 12, borderRadius: 12, alignItems: 'center', backgroundColor: inputBg }}
                  >
                    <Text style={{ color: mutedText, fontWeight: '700' }}>Cancel</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={handleConfirmRecordPayment}
                    disabled={recordingPay}
                    style={{ flex: 1, paddingVertical: 12, borderRadius: 12, alignItems: 'center', backgroundColor: '#10B981' }}
                  >
                    <Text style={{ color: '#FFFFFF', fontWeight: '800' }}>{recordingPay ? 'Saving...' : 'Confirm Payment'}</Text>
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          </Modal>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalContainer: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(11, 30, 61, 0.58)' },
  modalContent: { borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingBottom: Platform.OS === 'ios' ? 40 : 24, overflow: 'hidden' },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingVertical: 16,
  },
  headerIconBox: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: { flex: 1, fontSize: 18, fontWeight: '800', marginRight: 10 },
  doneBtn: { backgroundColor: '#2563EB', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8 },
  doneBtnText: { color: '#FFFFFF', fontWeight: '800', fontSize: 13 },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabBar: { flexDirection: 'row', justifyContent: 'space-around', borderBottomWidth: 1 },
  tabItem: { paddingVertical: 14, paddingHorizontal: 20 },
  card: { borderWidth: 1, borderRadius: 16, padding: 16, marginBottom: 14 },
  sectionTitle: { fontSize: 11, fontWeight: '800', letterSpacing: 0.8, marginBottom: 12 },
  label: { fontSize: 12, marginBottom: 6, fontWeight: '600' },
  input: { borderWidth: 1, borderRadius: 10, padding: 12, fontWeight: '600' },
  inputSmall: { borderWidth: 1, borderRadius: 10, padding: 10, fontWeight: '600' },
  saveBtn: {
    backgroundColor: '#2563EB',
    padding: 15,
    borderRadius: 14,
    alignItems: 'center',
    marginTop: 10,
  },
  saveBtnText: { color: '#fff', fontWeight: '800', fontSize: 15 },
  statusBadge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 7, alignSelf: 'center' },
  actionBtn: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10 },
  progressBarBg: { height: 8, borderRadius: 4, overflow: 'hidden' },
  progressBarFill: { height: '100%', backgroundColor: '#10B981', borderRadius: 4 }
});
