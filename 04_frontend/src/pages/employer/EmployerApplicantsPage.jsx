import React, { useState, useEffect, useMemo } from 'react';
import { Users, FileText, UserCheck, AlertTriangle } from 'lucide-react';
import { Button, AnimatedModal } from '../../components/ui';
import EmptyState from '../../components/common/EmptyState';
import { API_BASE, formatApiError, resolveFileUrl } from '../../config/api';
import ExportMenu from '../../components/common/ExportMenu';

const STATUS_BADGE = {
  PENDING: { label: 'Chờ duyệt', bg: '#FEF3C7', color: '#78350F' },
  REVIEWING: { label: 'Đang xem xét', bg: '#E0F2FE', color: '#075985' },
  SHORTLISTED: { label: 'Đã duyệt', bg: '#ECFDF5', color: '#065F46' },
  ACCEPTED: { label: 'Đã nhận', bg: '#DCFCE7', color: '#14532D' },
  REJECTED: { label: 'Từ chối', bg: '#FEE2E2', color: '#7F1D1D' },
};

export default function EmployerApplicantsPage({
  currentUser,
  selectedJob = null,
  showToast,
  onNavigateSelection,
  onNavigateAssignments
}) {
  const [activeTab, setActiveTab] = useState('applications'); // WF-E06
  const [loading, setLoading] = useState(false);
  const [jobs, setJobs] = useState([]);
  const [currentJobId, setCurrentJobId] = useState(selectedJob?.id || 'ALL');

  // Applications state
  const [applications, setApplications] = useState([]);
  const [appFilter, setAppFilter] = useState('ALL'); // ALL, PENDING, SHORTLISTED, REJECTED

  // WF-E08: Candidate Selection (A3 Rule) Modal State
  const [selectionModalOpen, setSelectionModalOpen] = useState(false);
  const [targetJobForSelection, setTargetJobForSelection] = useState(null);
  const [selectedCandidateId, setSelectedCandidateId] = useState(null);
  const [submittingSelection, setSubmittingSelection] = useState(false);

  // WF-E13: Student Profile View Modal State
  const [viewingStudent, setViewingStudent] = useState(null);

  // Fetch Jobs & Data
  const fetchData = async () => {
    if (!currentUser?.token) return;
    try {
      setLoading(true);
      const headers = { Authorization: `Bearer ${currentUser.token}` };

      // 1. Fetch Employer's Jobs
      const resJobs = await fetch(`${API_BASE}/jobs/my-jobs`, { headers });
      const dataJobs = await resJobs.json();
      let fetchedJobs = [];
      if (dataJobs.success && Array.isArray(dataJobs.data)) {
        fetchedJobs = dataJobs.data;
      }
      setJobs(fetchedJobs);

      // 2. Tải hồ sơ ứng tuyển của tất cả tin (song song)
      const results = await Promise.all(fetchedJobs.filter(j => j.id).map(async (j) => {
        try {
          const resApp = await fetch(`${API_BASE}/applications/job/${j.id}`, { headers });
          const dataApp = await resApp.json();
          return dataApp.success && Array.isArray(dataApp.data)
            ? dataApp.data.map(a => ({ ...a, job_title: j.title, job_id: j.id }))
            : [];
        } catch (err) {
          console.warn('Error fetching job apps:', err);
          return [];
        }
      }));
      setApplications(results.flat());
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [currentUser]);

  // Update current job if prop changes
  useEffect(() => {
    if (selectedJob) {
      setCurrentJobId(selectedJob.id);
      setActiveTab('applications');
    }
  }, [selectedJob]);

  // Filtered Applications (WF-E06)
  const filteredApplications = useMemo(() => {
    return applications.filter(app => {
      if (currentJobId !== 'ALL' && String(app.job_id) !== String(currentJobId)) return false;
      if (appFilter === 'PENDING' && app.status !== 'PENDING') return false;
      if (appFilter === 'SHORTLISTED' && app.status !== 'SHORTLISTED') return false;
      if (appFilter === 'REJECTED' && app.status !== 'REJECTED') return false;
      if (appFilter === 'WITHDRAWN' && app.status !== 'WITHDRAWN') return false;
      return true;
    });
  }, [applications, currentJobId, appFilter]);

  // Handle Mark Shortlist / Reviewing
  const handleUpdateApplicationStatus = async (appId, newStatus) => {
    let note;
    if (newStatus === 'REJECTED') {
      const input = window.prompt('Lý do từ chối hồ sơ (sinh viên sẽ nhận được thông báo kèm lý do):', 'Không phù hợp tiêu chí tuyển dụng hiện tại.');
      if (input === null) return; // bấm Hủy
      note = input.trim();
      if (!note) {
        showToast('Vui lòng nhập lý do từ chối.', 'error');
        return;
      }
    }
    try {
      const res = await fetch(`${API_BASE}/applications/${appId}/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${currentUser.token}`
        },
        body: JSON.stringify({ status: newStatus, note })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || 'Không cập nhật được trạng thái hồ sơ.');
      showToast(newStatus === 'REJECTED' ? 'Đã từ chối hồ sơ.' : 'Đã duyệt hồ sơ.', 'success');
      setApplications(prev => prev.map(a => a.id === appId ? { ...a, status: newStatus, rejection_reason: data.data?.rejection_reason ?? a.rejection_reason } : a));
    } catch (err) {
      // Không đổi giao diện khi server chưa lưu — trước đây báo "thành công" dù API lỗi
      showToast(formatApiError(err, 'Không cập nhật được trạng thái hồ sơ'), 'error');
    }
  };

  // Open Selection Screen/Modal (WF-E08)
  const handleOpenSelection = (targetJob) => {
    if (onNavigateSelection) {
      onNavigateSelection(targetJob);
      return;
    }
    setTargetJobForSelection(targetJob);
    setSelectedCandidateId(null);
    setSelectionModalOpen(true);
  };

  // Submit Candidate Selection (WF-E08 - A3 RULE Enforcement)
  const handleConfirmSelection = async () => {
    if (!selectedCandidateId || !targetJobForSelection) {
      if (showToast) showToast('Vui lòng chọn 1 ứng viên xuất sắc nhất để chấp nhận!', 'error');
      return;
    }

    try {
      setSubmittingSelection(true);
      const payload = { applicationIds: [parseInt(selectedCandidateId, 10)] };

      const res = await fetch(`${API_BASE}/jobs/${targetJobForSelection.id}/selections`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${currentUser.token}`
        },
        body: JSON.stringify(payload)
      });

      const data = await res.json();
      if (data.success) {
        if (showToast) {
          showToast(
            'Tuyển ứng viên thành công! Đã kích hoạt hợp đồng làm việc.',
            'success'
          );
        }
        setSelectionModalOpen(false);
        fetchData();
        if (onNavigateAssignments) {
          setTimeout(() => onNavigateAssignments(), 1200);
        }
      } else {
        throw new Error(data.message || 'Lỗi tuyển chọn ứng viên');
      }
    } catch (err) {
      if (showToast) showToast(formatApiError(err, 'Lỗi kích hoạt hợp đồng'), 'error');
    } finally {
      setSubmittingSelection(false);
    }
  };

  // Open Student Profile View (WF-E13)
  const handleViewStudentProfile = (student) => {
    setViewingStudent(student);
  };

  // Hồ sơ chụp lúc nộp đơn (đơn cũ có thể không có) — chỉ hiển thị dữ liệu thật, không điền dữ liệu mẫu
  const snap = (() => {
    const s = viewingStudent?.profile_snapshot;
    if (!s) return {};
    if (typeof s === 'string') { try { return JSON.parse(s); } catch { return {}; } }
    return s;
  })();
  const viewSkills = snap.skills
    ? (Array.isArray(snap.skills) ? snap.skills : String(snap.skills).split(',')).map(s => String(s).trim()).filter(Boolean)
    : [];

  return (
    <div style={{ width: '100%', maxWidth: 'none', paddingBottom: 60 }}>
      {/* Top Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 14, marginBottom: 20 }}>
        <div>
          <div style={{ fontSize: 12, fontWeight: 800, color: 'var(--color-primary)', textTransform: 'uppercase', letterSpacing: '0.6px', marginBottom: 4 }}>
            QUẢN LÝ ỨNG VIÊN
          </div>
          <h1 style={{ fontSize: 24, fontWeight: 800, color: 'var(--color-text)', margin: 0 }}>
            Hồ sơ Ứng tuyển & Tuyển chọn Ứng viên
          </h1>
        </div>

        {/* Job Selection Dropdown */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <ExportMenu
            disabled={loading || jobs.length === 0}
            onError={() => showToast && showToast('Xuất báo cáo thất bại', 'error')}
            getReport={async () => {
              const headers = { Authorization: `Bearer ${currentUser.token}` };
              const targetJobs = jobs.filter(j => j.id && (currentJobId === 'ALL' || String(j.id) === String(currentJobId)));
              let rows = [];
              for (const j of targetJobs) {
                const res = await fetch(`${API_BASE}/applications/job/${j.id}`, { headers });
                const data = await res.json();
                if (!res.ok || !data.success) throw new Error(data.message || 'Không tải được hồ sơ');
                rows = rows.concat((data.data || []).map(a => ({ ...a, job_title: j.title })));
              }
              if (appFilter !== 'ALL') rows = rows.filter(a => a.status === appFilter);
              const APP_STATUS = { PENDING: 'Chờ xem xét', REVIEWING: 'Đang xem xét', SHORTLISTED: 'Đã duyệt', ACCEPTED: 'Đã nhận', REJECTED: 'Từ chối', WITHDRAWN: 'Ứng viên rút hồ sơ' };
              const n = (s) => rows.filter(a => a.status === s).length;
              return {
                title: 'Báo cáo hồ sơ ứng tuyển',
                subtitle: `Tin tuyển dụng: ${currentJobId === 'ALL' ? 'Tất cả' : targetJobs[0]?.title || currentJobId} · Trạng thái: ${appFilter === 'ALL' ? 'Tất cả' : APP_STATUS[appFilter]}`,
                fileName: 'ho-so-ung-tuyen',
                author: currentUser?.full_name,
                summary: [['Tổng hồ sơ', rows.length], ['Chờ / đang xem xét', n('PENDING') + n('REVIEWING')], ['Đã duyệt', n('SHORTLISTED')], ['Đã nhận', n('ACCEPTED')], ['Từ chối / rút', n('REJECTED') + n('WITHDRAWN')]],
                columns: [
                  { header: 'Ứng viên', value: a => a.student_name, width: 24 },
                  { header: 'Email', value: a => a.student_email, width: 30 },
                  { header: 'Số điện thoại', value: a => a.student_phone, width: 14 },
                  { header: 'Trường', value: a => a.university, width: 30 },
                  { header: 'Ngành', value: a => a.major, width: 22 },
                  { header: 'Vị trí ứng tuyển', value: a => a.job_title, width: 30 },
                  { header: 'Ngày nộp', value: a => a.applied_at, type: 'date', width: 12 },
                  { header: 'Trạng thái', value: a => APP_STATUS[a.status] || a.status, width: 18 },
                  { header: 'Ghi chú / lý do', value: a => a.rejection_reason || a.withdraw_reason, width: 34 },
                ],
                rows,
              };
            }}
          />
          <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--color-text-secondary)' }}>
            Lọc theo tin tuyển dụng:
          </span>
          <select
            value={currentJobId}
            onChange={(e) => setCurrentJobId(e.target.value)}
            style={{
              padding: '8px 14px',
              borderRadius: 8,
              border: '1.5px solid var(--color-border)',
              fontSize: 13.5,
              fontWeight: 600,
              background: '#ffffff',
              maxWidth: 320
            }}
          >
            <option value="ALL">Tất cả tin tuyển dụng ({jobs.length})</option>
            {jobs.map(j => (
              <option key={j.id} value={j.id}>
                #{j.id} - {j.title} ({j.work_type || 'PART_TIME'})
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Tabs */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--color-border)', marginBottom: 20, flexWrap: 'wrap', gap: 12 }}>
        <div style={{ display: 'flex', gap: 10 }}>
          <button
            onClick={() => setActiveTab('applications')}
            style={{
              padding: '10px 18px',
              fontSize: 14,
              fontWeight: 700,
              background: 'none',
              border: 'none',
              borderBottom: activeTab === 'applications' ? '3px solid var(--color-primary)' : '3px solid transparent',
              color: activeTab === 'applications' ? 'var(--color-primary)' : 'var(--color-text-secondary)',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: 8
            }}
          >
            <Users size={16} /> Đơn ứng tuyển (Part-time & Full-time)
            <span style={{ fontSize: 11, background: '#E2E8F0', padding: '2px 8px', borderRadius: 10, color: '#334155' }}>
              {filteredApplications.length}
            </span>
          </button>

        </div>

        {/* CTA to WF-E08 Candidate Selection */}
        {jobs.length > 0 && (
          <Button
            variant="primary"
            onClick={() => {
              const target = jobs.find(j => String(j.id) === String(currentJobId)) || jobs[0];
              handleOpenSelection(target);
            }}
            style={{ padding: '8px 16px', fontSize: 13, fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 6, boxShadow: 'var(--shadow-sm)' }}
          >
            <UserCheck size={16} /> Tuyển chọn ứng viên chính thức
          </Button>
        )}
      </div>

      {/* ================= TAB 1: WF-E06 — APPLICANT MANAGEMENT ================= */}
      {activeTab === 'applications' && (
        <div>
          {/* Status Filter Pills */}
          <div style={{ display: 'flex', gap: 8, marginBottom: 16, flexWrap: 'wrap' }}>
            {[
              { id: 'ALL', label: 'Tất cả hồ sơ' },
              { id: 'PENDING', label: 'Chờ duyệt' },
              { id: 'SHORTLISTED', label: 'Đã duyệt' },
              { id: 'REJECTED', label: 'Từ chối' },
              { id: 'WITHDRAWN', label: 'Đã hủy / Rút đơn' },
            ].map(tab => (
              <button
                key={tab.id}
                onClick={() => setAppFilter(tab.id)}
                style={{
                  background: appFilter === tab.id ? 'var(--color-primary)' : '#ffffff',
                  color: appFilter === tab.id ? '#ffffff' : 'var(--color-text-secondary)',
                  border: '1px solid',
                  borderColor: appFilter === tab.id ? 'var(--color-primary)' : 'var(--color-border)',
                  borderRadius: 20,
                  padding: '5px 14px',
                  fontSize: 12.5,
                  fontWeight: 700,
                  cursor: 'pointer'
                }}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {filteredApplications.length === 0 ? (
            <EmptyState
              title="Chưa có hồ sơ ứng tuyển nào"
              description="Hiện tại chưa có sinh viên nộp hồ sơ cho tiêu chí lọc đã chọn."
            />
          ) : (
            <div style={{ background: '#ffffff', borderRadius: 16, border: '1px solid var(--color-border)', overflow: 'hidden', padding: '4px 8px 8px', boxShadow: 'var(--shadow-sm)' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: 13.5 }}>
                <thead>
                  <tr style={{ background: '#FAFAFD', borderBottom: '2px solid #F1F5F9', color: 'var(--color-text-secondary)', fontSize: 12.5, textTransform: 'uppercase' }}>
                    <th style={{ padding: '14px 16px', fontWeight: 700 }}>Sinh viên</th>
                    <th style={{ padding: '14px 16px', fontWeight: 700 }}>Vị trí / Tin tuyển dụng</th>
                    <th style={{ padding: '14px 16px', fontWeight: 700 }}>CV / Hồ sơ</th>
                    <th style={{ padding: '14px 16px', fontWeight: 700 }}>Thời gian</th>
                    <th style={{ padding: '14px 16px', fontWeight: 700 }}>Trạng thái</th>
                    <th style={{ padding: '14px 16px', fontWeight: 700, textAlign: 'right' }}>Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredApplications.map((app, index) => (
                    <tr key={app.id || index} style={{ borderBottom: '1px solid #F1F5F9' }}>
                      <td style={{ padding: '14px 16px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                          <div style={{
                            width: 36,
                            height: 36,
                            borderRadius: '50%',
                            background: 'var(--color-lavender-light)',
                            color: 'var(--color-primary)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            fontSize: 14,
                            fontWeight: 800,
                            overflow: 'hidden',
                            flexShrink: 0
                          }}>
                            {app.student_avatar
                              ? <img src={resolveFileUrl(app.student_avatar)} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                              : (app.student_name?.charAt(0) || 'S')}
                          </div>
                          <div>
                            <div style={{ fontWeight: 700, color: 'var(--color-text)' }}>
                              {app.student_name || 'Ứng viên'}
                            </div>
                            <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>
                              {app.university || 'Chưa cập nhật trường'}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td style={{ padding: '14px 16px', fontWeight: 600 }}>
                        {app.job_title}
                      </td>

                      <td style={{ padding: '14px 16px' }}>
                        {resolveFileUrl(app.cv_url) ? (
                          <a
                            href={resolveFileUrl(app.cv_url)}
                            target="_blank"
                            rel="noreferrer"
                            style={{ color: '#594675', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 4, textDecoration: 'none', whiteSpace: 'nowrap' }}
                          >
                            <FileText size={14} /> Xem CV
                          </a>
                        ) : (
                          <span style={{ color: 'var(--color-text-secondary)', fontSize: 12.5, whiteSpace: 'nowrap' }}>Chưa có CV</span>
                        )}
                      </td>

                      <td style={{ padding: '14px 16px', color: 'var(--color-text-secondary)', fontSize: 12.5 }}>
                        {app.applied_at ? new Date(app.applied_at).toLocaleDateString('vi-VN') : '—'}
                      </td>

                      <td style={{ padding: '14px 16px' }}>
                        {app.status === 'WITHDRAWN' ? (
                          <div>
                            <span style={{
                              display: 'inline-block',
                              padding: '3px 10px',
                              borderRadius: 16,
                              fontSize: 12.5,
                              fontWeight: 700,
                              whiteSpace: 'nowrap',
                              background: '#F1F5F9',
                              color: '#334155',
                              border: '1px solid #CBD5E1'
                            }}>
                              Đã hủy ứng tuyển
                            </span>
                            {app.withdraw_reason && (
                              <div style={{ fontSize: 12.5, color: '#991B1B', marginTop: 4, maxWidth: 200, lineHeight: 1.4 }} title={app.withdraw_reason}>
                                Lý do: {app.withdraw_reason}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span style={{
                            display: 'inline-block',
                            padding: '3px 10px',
                            borderRadius: 16,
                            fontSize: 12.5,
                            fontWeight: 700,
                            whiteSpace: 'nowrap',
                            background: (STATUS_BADGE[app.status] || STATUS_BADGE.PENDING).bg,
                            color: (STATUS_BADGE[app.status] || STATUS_BADGE.PENDING).color
                          }}>
                            {(STATUS_BADGE[app.status] || STATUS_BADGE.PENDING).label}
                          </span>
                        )}
                        {app.status === 'REJECTED' && app.rejection_reason && (
                          <div style={{ fontSize: 12.5, color: '#991B1B', marginTop: 4, maxWidth: 200, lineHeight: 1.4 }} title={app.rejection_reason}>
                            Lý do: {app.rejection_reason}
                          </div>
                        )}
                      </td>

                      <td style={{ padding: '14px 16px', textAlign: 'right' }}>
                        <div style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                          <button
                            onClick={() => handleViewStudentProfile(app)}
                            title="Xem chi tiết hồ sơ sinh viên"
                            style={{ background: '#ffffff', border: '1px solid var(--color-border)', borderRadius: 6, padding: '5px 10px', fontSize: 12.5, fontWeight: 700, color: '#594675', cursor: 'pointer', whiteSpace: 'nowrap' }}
                          >
                            Xem hồ sơ
                          </button>

                          {['PENDING', 'REVIEWING', 'SHORTLISTED'].includes(app.status) ? (
                            <>
                              {app.status !== 'SHORTLISTED' && (
                                <button
                                  onClick={() => handleUpdateApplicationStatus(app.id, 'SHORTLISTED')}
                                  style={{ background: '#ECFDF5', border: '1px solid #A7F3D0', borderRadius: 6, padding: '5px 10px', fontSize: 12.5, fontWeight: 700, color: '#065F46', cursor: 'pointer', whiteSpace: 'nowrap' }}
                                >
                                  Duyệt
                                </button>
                              )}

                              <button
                                onClick={() => handleUpdateApplicationStatus(app.id, 'REJECTED')}
                                style={{ background: '#FFF1F2', border: '1px solid #FECDD3', borderRadius: 6, padding: '5px 10px', fontSize: 12.5, fontWeight: 700, color: '#9F1239', cursor: 'pointer', whiteSpace: 'nowrap' }}
                              >
                                Từ chối
                              </button>
                            </>
                          ) : (
                            <span style={{ fontSize: 12.5, color: '#475569', padding: '5px 4px', whiteSpace: 'nowrap' }}>
                              {app.status === 'WITHDRAWN' ? 'Đã hủy' : 'Đã xử lý'}
                            </span>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ================= MODAL: WF-E08 — CANDIDATE SELECTION (A3 RULE ENFORCEMENT) ================= */}
      {selectionModalOpen && targetJobForSelection && (
        <AnimatedModal isOpen={selectionModalOpen} onClose={() => setSelectionModalOpen(false)} maxWidth={780}>
          <div style={{ padding: '24px 28px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 16 }}>
              <div>
                <span style={{
                  fontSize: 11.5,
                  fontWeight: 800,
                  background: '#ECFDF5',
                  color: '#047857',
                  border: '1px solid #A7F3D0',
                  padding: '3px 10px',
                  borderRadius: 12
                }}>
                  QUY TẮC TUYỂN DỤNG — CHỈ ĐƯỢC CHỌN 1 ỨNG VIÊN
                </span>
                <h2 style={{ fontSize: 20, fontWeight: 800, color: 'var(--color-text)', margin: '8px 0 4px 0' }}>
                  Tuyển chọn ứng viên chính thức
                </h2>
                <div style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>
                  Công việc: <strong style={{ color: 'var(--color-text)' }}>{targetJobForSelection.title}</strong> • Loại: {targetJobForSelection.work_type}
                </div>
              </div>
            </div>

            {/* Target & KPI Boxes matching Wireframe WF-E08 */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12, marginBottom: 20 }}>
              <div style={{ background: '#F8F7FB', padding: '12px 14px', borderRadius: 10, border: '1px solid var(--color-border)' }}>
                <div style={{ fontSize: 11.5, color: 'var(--color-text-secondary)' }}>Chỉ tiêu tuyển dụng:</div>
                <div style={{ fontSize: 18, fontWeight: 800, color: 'var(--color-text)' }}>
                  {targetJobForSelection.quantity_required || targetJobForSelection.headcount || 1} người
                </div>
              </div>

              <div style={{ background: '#F8F7FB', padding: '12px 14px', borderRadius: 10, border: '1px solid var(--color-border)' }}>
                <div style={{ fontSize: 11.5, color: 'var(--color-text-secondary)' }}>Đã chọn (M):</div>
                <div style={{ fontSize: 18, fontWeight: 800, color: selectedCandidateId ? 'var(--color-success)' : 'var(--color-text)' }}>
                  {selectedCandidateId ? 1 : 0} người
                </div>
              </div>

              <div style={{ background: '#F8F7FB', padding: '12px 14px', borderRadius: 10, border: '1px solid var(--color-border)' }}>
                <div style={{ fontSize: 11.5, color: 'var(--color-text-secondary)' }}>Còn lại (N - M):</div>
                <div style={{ fontSize: 18, fontWeight: 800, color: 'var(--color-primary)' }}>
                  {Math.max(0, (targetJobForSelection.quantity_required || targetJobForSelection.headcount || 1) -(selectedCandidateId ? 1 : 0))} người
                </div>
              </div>
            </div>

            {/* Warning Banner regarding Rule A3 */}
            <div style={{
              background: '#FFFBEB',
              border: '1.5px solid #FCD34D',
              borderRadius: 10,
              padding: '12px 16px',
              fontSize: 13,
              color: '#92400E',
              marginBottom: 20,
              display: 'flex',
              alignItems: 'center',
              gap: 10
            }}>
              <AlertTriangle size={18} color="#D97706" style={{ flexShrink: 0 }} />
              <div>
                <strong>LƯU Ý NGHIỆP VỤ:</strong> Tuyến này sẽ kích hoạt Hợp đồng làm việc (Work Assignment). 
                Khi bạn bấm xác nhận chọn, ứng viên này sẽ được tiếp nhận và các ứng viên còn lại sẽ được cập nhật trạng thái tương ứng.
              </div>
            </div>

            {/* Candidate Radio List */}
            <div style={{ maxHeight: 260, overflowY: 'auto', border: '1px solid var(--color-border)', borderRadius: 10, marginBottom: 20 }}>
              {applications.filter(a => String(a.job_id) === String(targetJobForSelection.id) && ['PENDING', 'REVIEWING', 'SHORTLISTED'].includes(a.status)).map(candidate => {
                const isSelected = String(selectedCandidateId) === String(candidate.id);
                return (
                  <div
                    key={candidate.id}
                    onClick={() => setSelectedCandidateId(candidate.id)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '12px 16px',
                      borderBottom: '1px solid #F1F5F9',
                      cursor: 'pointer',
                      background: isSelected ? 'var(--color-primary-light)' : '#ffffff'
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                      <input
                        type="radio"
                        checked={isSelected}
                        onChange={() => setSelectedCandidateId(candidate.id)}
                        style={{ cursor: 'pointer', width: 16, height: 16 }}
                      />
                      <div>
                        <div style={{ fontWeight: 800, color: 'var(--color-text)', fontSize: 13.5 }}>
                          {candidate.student_name || 'Ứng viên sinh viên'}
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>
                          {candidate.university || 'Chưa cập nhật trường'} • Trạng thái: {(STATUS_BADGE[candidate.status] || { label: candidate.status }).label}
                        </div>
                      </div>
                    </div>

                    <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--color-primary)' }}>
                      {candidate.proposed_price ? `${Number(candidate.proposed_price).toLocaleString()} đ` : 'Part-time'}
                    </div>
                  </div>
                );
              })}
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 12 }}>
              <Button variant="secondary" onClick={() => setSelectionModalOpen(false)}>
                Hủy
              </Button>
              <Button
                variant="primary"
                disabled={!selectedCandidateId || submittingSelection}
                onClick={handleConfirmSelection}
                style={{ padding: '8px 22px', fontSize: 13.5, fontWeight: 700 }}
              >
                {submittingSelection ? 'Đang kích hoạt...' : 'Chấp thuận & Khởi tạo Hợp đồng'}
              </Button>
            </div>
          </div>
        </AnimatedModal>
      )}

      {/* ================= MODAL: STUDENT PROFILE VIEW ================= */}
      {viewingStudent && (
        <AnimatedModal isOpen={!!viewingStudent} onClose={() => setViewingStudent(null)} maxWidth={700}>
          <div style={{ padding: '24px 28px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
              <div style={{ fontSize: 12, fontWeight: 800, color: 'var(--color-primary)', textTransform: 'uppercase' }}>
                HỒ SƠ ỨNG VIÊN SINH VIÊN
              </div>
              <Button variant="secondary" onClick={() => setViewingStudent(null)} style={{ padding: '4px 12px', fontSize: 12 }}>
                Đóng
              </Button>
            </div>

            {/* Header Profile Box */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginBottom: 20, paddingBottom: 16, borderBottom: '1px solid var(--color-border)' }}>
              <div style={{
                width: 64,
                height: 64,
                borderRadius: '50%',
                background: 'linear-gradient(135deg, #7565A8 0%, #A997C5 100%)',
                color: '#ffffff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: 24,
                fontWeight: 800,
                overflow: 'hidden',
                flexShrink: 0
              }}>
                {viewingStudent.student_avatar
                  ? <img src={resolveFileUrl(viewingStudent.student_avatar)} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                  : (viewingStudent.student_name?.charAt(0) || 'S')}
              </div>

              <div>
                <h3 style={{ fontSize: 18, fontWeight: 800, color: 'var(--color-text)', margin: '0 0 4px 0' }}>
                  {viewingStudent.student_name || snap.full_name || 'Ứng viên'}
                </h3>
                <div style={{ fontSize: 13, color: 'var(--color-text-secondary)', marginBottom: 4 }}>
                  {[viewingStudent.university || snap.school, viewingStudent.major || snap.major].filter(Boolean).join(' — ') || 'Chưa cập nhật trường / ngành'}
                </div>
                <div style={{ fontSize: 12, color: 'var(--color-primary)', fontWeight: 600 }}>
                  {[snap.province && `Địa điểm: ${snap.province}`, (viewingStudent.student_email || snap.email) && `Email: ${viewingStudent.student_email || snap.email}`, (viewingStudent.student_phone || snap.phone) && `SĐT: ${viewingStudent.student_phone || snap.phone}`].filter(Boolean).join(' • ')}
                </div>
              </div>
            </div>

            {/* Thư ứng tuyển */}
            {viewingStudent.cover_letter && (
              <div style={{ marginBottom: 18 }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--color-text)', marginBottom: 6 }}>
                  Thư ứng tuyển
                </div>
                <p style={{ fontSize: 13.5, color: 'var(--color-text-secondary)', lineHeight: 1.6, margin: 0, whiteSpace: 'pre-line' }}>
                  {viewingStudent.cover_letter}
                </p>
              </div>
            )}

            {/* Bio */}
            {snap.bio && (
              <div style={{ marginBottom: 18 }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--color-text)', marginBottom: 6 }}>
                  Giới thiệu bản thân
                </div>
                <p style={{ fontSize: 13.5, color: 'var(--color-text-secondary)', lineHeight: 1.6, margin: 0, whiteSpace: 'pre-line' }}>
                  {snap.bio}
                </p>
              </div>
            )}

            {/* Skills */}
            {viewSkills.length > 0 && (
              <div style={{ marginBottom: 18 }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--color-text)', marginBottom: 8 }}>
                  Kỹ năng chuyên môn
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {viewSkills.map((sk, idx) => (
                    <span key={idx} style={{ background: '#F1F5F9', color: '#334155', padding: '4px 10px', borderRadius: 12, fontSize: 12, fontWeight: 600 }}>
                      {sk}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {!viewingStudent.cover_letter && !snap.bio && viewSkills.length === 0 && (
              <p style={{ fontSize: 13, color: 'var(--color-text-secondary)', margin: '0 0 18px 0' }}>
                Ứng viên chưa cung cấp thêm thông tin giới thiệu hay kỹ năng.
              </p>
            )}

            {/* CV Link & Action */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: 16, borderTop: '1px solid var(--color-border)' }}>
              {resolveFileUrl(viewingStudent.cv_url) ? <a
                href={resolveFileUrl(viewingStudent.cv_url)}
                target="_blank"
                rel="noreferrer"
                style={{
                  background: 'var(--color-primary-light)',
                  border: '1px solid var(--color-primary)',
                  color: 'var(--color-primary)',
                  padding: '8px 16px',
                  borderRadius: 8,
                  fontSize: 13,
                  fontWeight: 700,
                  textDecoration: 'none',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6
                }}
              >
                <FileText size={15} /> Xem hồ sơ CV đầy đủ (PDF)
              </a> : (
                <span style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>Ứng viên chưa đính kèm CV</span>
              )}

              {['PENDING', 'REVIEWING', 'SHORTLISTED'].includes(viewingStudent.status) && (
                <Button
                  variant="primary"
                  onClick={() => {
                    setViewingStudent(null);
                    const job = jobs.find(j => j.id === viewingStudent.job_id) || jobs[0];
                    handleOpenSelection(job);
                  }}
                  style={{ padding: '8px 16px', fontSize: 13, fontWeight: 700 }}
                >
                  Chọn ứng viên này
                </Button>
              )}
            </div>
          </div>
        </AnimatedModal>
      )}
    </div>
  );
}
