import React, { useState, useEffect, useMemo } from 'react';
import { Plus, Search, Eye, Edit3, RefreshCw, AlertTriangle } from 'lucide-react';
import { Button } from '../../components/ui';
import EmptyState from '../../components/common/EmptyState';
import StatusBadge from '../../components/common/StatusBadge';
import { API_BASE, formatApiError } from '../../config/api';
import ExportMenu from '../../components/common/ExportMenu';
import { getStatusInfo } from '../../utils/formatters';
import { formatSalary } from '../../utils/jobDisplay';

export default function EmployerJobsPage({
  currentUser,
  onNavigateCreateJob,
  onEditJob,
  onViewApplicants,
  showToast
}) {
  const [jobs, setJobs] = useState([]);
  const [loading, setLoading] = useState(false);
  const [statusFilter, setStatusFilter] = useState('ALL'); // ALL, DRAFT, PENDING, PUBLISHED, CLOSED, REJECTED
  const [searchKeyword, setSearchKeyword] = useState('');
  const [actionLoadingId, setActionLoadingId] = useState(null);

  // Fetch employer's jobs from API
  const fetchJobs = async () => {
    if (!currentUser?.token) return;
    try {
      setLoading(true);
      const res = await fetch(`${API_BASE}/jobs/my-jobs`, {
        headers: { Authorization: `Bearer ${currentUser.token}` }
      });
      const data = await res.json();
      if (data.success && Array.isArray(data.data)) {
        setJobs(data.data);
      }
    } catch (err) {
      console.warn('Lỗi fetch jobs:', err);
      if (showToast) showToast(formatApiError(err, 'Lỗi tải danh sách tin'), 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchJobs();
  }, [currentUser]);

  // Handle Close / Reopen Job (PATCH /api/jobs/:id/status)
  const handleToggleJobStatus = async (jobId, currentStatus) => {
    const newStatus = currentStatus === 'OPEN' || currentStatus === 'RECRUITING' ? 'CLOSED' : 'OPEN';
    const actionLabel = newStatus === 'CLOSED' ? 'đóng nhận hồ sơ' : 'mở lại tin tuyển dụng';

    if (!confirm(`Bạn có chắc chắn muốn ${actionLabel} cho tin tuyển dụng #${jobId}?`)) {
      return;
    }

    try {
      setActionLoadingId(jobId);
      const res = await fetch(`${API_BASE}/jobs/${jobId}/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${currentUser.token}`
        },
        body: JSON.stringify({ status: newStatus })
      });
      const data = await res.json();
      if (data.success) {
        if (showToast) showToast(`Đã cập nhật trạng thái tin thành công: ${newStatus}`, 'success');
        setJobs(prev => prev.map(j => j.id === jobId ? { ...j, status: newStatus } : j));
      } else {
        throw new Error(data.message || 'Lỗi cập nhật trạng thái');
      }
    } catch (err) {
      if (showToast) showToast(formatApiError(err, 'Lỗi cập nhật trạng thái'), 'error');
    } finally {
      setActionLoadingId(null);
    }
  };

  // Filtered jobs
  const filteredJobs = useMemo(() => {
    return jobs.filter(job => {
      // Status filter
      if (statusFilter === 'DRAFT' && job.status !== 'DRAFT') return false;
      if (statusFilter === 'PENDING' && (job.status !== 'PENDING' && job.moderation_status !== 'PENDING')) return false;
      if (statusFilter === 'PUBLISHED' && (job.status !== 'OPEN' && job.status !== 'RECRUITING' && job.status !== 'PUBLISHED')) return false;
      if (statusFilter === 'CLOSED' && job.status !== 'CLOSED') return false;
      if (statusFilter === 'EXPIRED') {
        const isPastDeadline = job.application_deadline && new Date(job.application_deadline) < new Date();
        if (job.status !== 'EXPIRED' && !isPastDeadline) return false;
      }
      if (statusFilter === 'REJECTED' && (job.status !== 'REJECTED' && job.moderation_status !== 'REJECTED')) return false;

      // Keyword filter
      if (searchKeyword.trim()) {
        const kw = searchKeyword.toLowerCase();
        const matchTitle = (job.title || '').toLowerCase().includes(kw);
        const matchCat = (job.category || '').toLowerCase().includes(kw);
        return matchTitle || matchCat;
      }
      return true;
    });
  }, [jobs, statusFilter, searchKeyword]);

  // Format date helper
  const formatDate = (iso) => {
    if (!iso) return '--/--/----';
    try {
      return new Date(iso).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
    } catch {
      return iso;
    }
  };

  // Render Status Badge
  const renderStatus = (job) => {
    const status = (job.moderation_status === 'REJECTED' || job.status === 'REJECTED') ? 'REJECTED' :
                   (job.moderation_status === 'PENDING' || job.status === 'PENDING') ? 'PENDING' :
                   job.status;
    return <StatusBadge status={status} />;
  };

  return (
    <div style={{ width: '100%', maxWidth: 'none', paddingBottom: 60 }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 16, marginBottom: 20 }}>
        <div>
          <div style={{ fontSize: 12, fontWeight: 800, color: 'var(--color-primary)', textTransform: 'uppercase', letterSpacing: '0.6px', marginBottom: 4 }}>
            QUẢN LÝ TIN TUYỂN DỤNG
          </div>
          <h1 style={{ fontSize: 24, fontWeight: 800, color: 'var(--color-text)', margin: 0 }}>
            Danh sách tin đăng của doanh nghiệp
          </h1>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <ExportMenu
            disabled={loading || jobs.length === 0}
            onError={() => showToast && showToast('Xuất báo cáo thất bại', 'error')}
            getReport={() => {
              const statusText = (j) => (j.moderation_status === 'REJECTED' || j.status === 'REJECTED') ? 'Bị từ chối'
                : (j.moderation_status === 'PENDING' || j.status === 'PENDING') ? 'Chờ duyệt'
                  : j.status === 'FILLED' ? 'Đủ người' : getStatusInfo(j.status).label;
              const apps = (j) => Number(j.total_applicants ?? j.applicant_count ?? j.applications_count ?? 0);
              return {
                title: 'Báo cáo tin tuyển dụng của doanh nghiệp',
                subtitle: `${currentUser?.company_name || currentUser?.full_name || ''}${searchKeyword.trim() ? ` · Từ khóa: "${searchKeyword.trim()}"` : ''}`,
                fileName: 'tin-tuyen-dung-doanh-nghiep',
                author: currentUser?.full_name,
                summary: [['Tổng số tin', filteredJobs.length],
                  ['Đang tuyển', filteredJobs.filter(j => j.status === 'OPEN' && j.moderation_status === 'APPROVED').length],
                  ['Chờ duyệt', filteredJobs.filter(j => j.moderation_status === 'PENDING').length],
                  ['Tổng lượt ứng tuyển', filteredJobs.reduce((s, j) => s + apps(j), 0)]],
                columns: [
                  { header: 'Mã tin', value: j => `#${j.id}`, width: 9 },
                  { header: 'Tiêu đề', value: j => j.title, width: 36 },
                  { header: 'Ngành nghề', value: j => j.category, width: 22 },
                  { header: 'Mức lương', value: j => formatSalary(j), width: 18 },
                  { header: 'Số lượng tuyển', value: j => j.headcount, type: 'number', width: 12 },
                  { header: 'Ứng tuyển', value: apps, type: 'number', width: 11 },
                  { header: 'Trạng thái', value: statusText, width: 14 },
                  { header: 'Ngày đăng', value: j => j.created_at, type: 'date', width: 12 },
                  { header: 'Hạn nộp', value: j => j.application_deadline || j.deadline, type: 'date', width: 12 },
                ],
                rows: filteredJobs,
              };
            }}
          />
          <button
            onClick={fetchJobs}
            disabled={loading}
            style={{
              background: '#ffffff',
              border: '1.5px solid var(--color-border)',
              padding: '8px 14px',
              borderRadius: 8,
              fontSize: 13,
              fontWeight: 700,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6
            }}
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Làm mới
          </button>

          <Button
            variant="primary"
            onClick={onNavigateCreateJob}
            style={{ padding: '8px 18px', fontSize: 13.5, fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 6 }}
          >
            <Plus size={16} /> Đăng tin mới
          </Button>
        </div>
      </div>

      {/* Filter Tabs */}
      <div style={{ background: '#ffffff', borderRadius: 14, border: '1px solid var(--color-border)', padding: '16px 20px', marginBottom: 20, boxShadow: 'var(--shadow-sm)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 14 }}>
          {/* Status Pills */}
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {[
              { id: 'ALL', label: 'Tất cả' },
              { id: 'DRAFT', label: 'Bản nháp' },
              { id: 'PENDING', label: 'Chờ duyệt' },
              { id: 'PUBLISHED', label: 'Đang mở' },
              { id: 'CLOSED', label: 'Đã đóng' },
              { id: 'EXPIRED', label: 'Hết hạn' },
              { id: 'REJECTED', label: 'Bị từ chối' },
            ].map(tab => (
              <button
                key={tab.id}
                onClick={() => setStatusFilter(tab.id)}
                style={{
                  background: statusFilter === tab.id ? 'var(--color-primary)' : '#F8F7FB',
                  color: statusFilter === tab.id ? '#ffffff' : 'var(--color-text-secondary)',
                  border: '1px solid',
                  borderColor: statusFilter === tab.id ? 'var(--color-primary)' : 'var(--color-border)',
                  borderRadius: 20,
                  padding: '5px 14px',
                  fontSize: 12.5,
                  fontWeight: 700,
                  cursor: 'pointer',
                  transition: 'all 0.15s ease'
                }}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Search Box */}
          <div style={{ position: 'relative', minWidth: 240 }}>
            <Search size={15} style={{ position: 'absolute', left: 12, top: 10, color: 'var(--color-text-secondary)' }} />
            <input
              type="text"
              value={searchKeyword}
              onChange={(e) => setSearchKeyword(e.target.value)}
              placeholder="Tìm theo tiêu đề hoặc ngành nghề..."
              style={{
                width: '100%',
                padding: '7px 12px 7px 34px',
                borderRadius: 8,
                border: '1.5px solid var(--color-border)',
                fontSize: 13,
                outline: 'none'
              }}
            />
          </div>
        </div>
      </div>

      {/* Jobs Table */}
      {loading ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {[1, 2, 3, 4].map(idx => (
            <div key={idx} style={{ height: 64, background: '#ffffff', borderRadius: 12, border: '1px solid var(--color-border)', animation: 'pulse 1.5s infinite' }} />
          ))}
        </div>
      ) : filteredJobs.length === 0 ? (
        <EmptyState
          title="Không tìm thấy tin tuyển dụng nào"
          description={
            jobs.length === 0 
              ? "Bạn chưa đăng tin tuyển dụng nào trên JobNest. Hãy tạo tin đầu tiên để tiếp cận sinh viên Văn Lang!"
              : "Không có tin tuyển dụng nào khớp với bộ lọc trạng thái hoặc từ khóa tìm kiếm."
          }
          actionLabel={jobs.length === 0 ? "+ Tạo tin tuyển dụng ngay" : undefined}
          onAction={jobs.length === 0 ? onNavigateCreateJob : undefined}
        />
      ) : (
        <div style={{ background: '#ffffff', borderRadius: 16, border: '1px solid var(--color-border)', overflow: 'hidden', padding: '4px 8px 8px', boxShadow: 'var(--shadow-sm)' }}>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: 13.5 }}>
              <thead>
                <tr style={{ background: '#FAFAFD', borderBottom: '2px solid #F1F5F9', color: 'var(--color-text-secondary)', fontSize: 12.5, textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                  <th style={{ padding: '14px 16px', fontWeight: 700 }}>Tiêu đề công việc</th>
                  <th style={{ padding: '14px 16px', fontWeight: 700 }}>Loại</th>
                  <th style={{ padding: '14px 16px', fontWeight: 700 }}>Số lượng</th>
                  <th style={{ padding: '14px 16px', fontWeight: 700 }}>Trạng thái</th>
                  <th style={{ padding: '14px 16px', fontWeight: 700 }}>Số hồ sơ</th>
                  <th style={{ padding: '14px 16px', fontWeight: 700 }}>Hạn nộp</th>
                  <th style={{ padding: '14px 16px', fontWeight: 700, textAlign: 'right' }}>Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {filteredJobs.map((job) => {
                  const applicantCount = job.applicant_count ?? job.total_applicants ?? (job.applications_count || 0);
                  const isRejected = job.status === 'REJECTED' || job.moderation_status === 'REJECTED';
                  const isOpen = job.status === 'OPEN' || job.status === 'RECRUITING' || job.status === 'PUBLISHED';

                  return (
                    <React.Fragment key={job.id}>
                      <tr 
                        style={{ borderBottom: isRejected ? 'none' : '1px solid #F1F5F9', transition: 'background 0.15s ease' }}
                        onMouseEnter={(e) => e.currentTarget.style.background = '#FBFBFE'}
                        onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}
                      >
                        {/* Title */}
                        <td style={{ padding: '16px' }}>
                          <div style={{ fontWeight: 800, color: 'var(--color-text)', marginBottom: 2 }}>
                            {job.title}
                          </div>
                          <div style={{ fontSize: 12, color: 'var(--color-primary)', fontWeight: 600 }}>
                            {formatSalary(job)} · {job.category || 'Việc làm'}
                          </div>
                        </td>

                        {/* Type */}
                        <td style={{ padding: '16px' }}>
                          <span style={{
                            display: 'inline-block',
                            padding: '3px 8px',
                            borderRadius: 6,
                            fontSize: 12.5,
                            fontWeight: 700,
                            whiteSpace: 'nowrap',
                            background: job.work_type === 'FULL_TIME' ? '#FFF7ED' : '#F1EEF8',
                            color: job.work_type === 'FULL_TIME' ? '#7C2D12' : '#4C3D7A',
                            border: `1px solid ${job.work_type === 'FULL_TIME' ? '#FDBA74' : '#C4B5FD'}`
                          }}>
                            {job.work_type === 'FULL_TIME' ? 'Full-time' : 'Part-time'}
                          </span>
                        </td>

                        {/* Slots */}
                        <td style={{ padding: '16px', fontWeight: 600 }}>
                          {job.quantity_required || job.headcount || job.slots || 1}
                        </td>

                        {/* Status */}
                        <td style={{ padding: '16px' }}>
                          {renderStatus(job)}
                        </td>

                        {/* Applications count */}
                        <td style={{ padding: '16px' }}>
                          <button
                            onClick={() => onViewApplicants && onViewApplicants(job)}
                            style={{
                              background: '#F1F5F9',
                              border: 'none',
                              padding: '4px 10px',
                              borderRadius: 12,
                              fontSize: 12.5,
                              fontWeight: 800,
                              color: 'var(--color-primary)',
                              cursor: 'pointer'
                            }}
                          >
                            {applicantCount} ứng viên
                          </button>
                        </td>

                        {/* Deadline */}
                        <td style={{ padding: '16px', color: 'var(--color-text-secondary)', fontSize: 12.5 }}>
                          {formatDate(job.application_deadline || job.deadline)}
                        </td>

                        {/* Actions */}
                        <td style={{ padding: '16px', textAlign: 'right' }}>
                          <div style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
                            <button
                              onClick={() => onViewApplicants && onViewApplicants(job)}
                              title="Xem ứng viên"
                              style={{ background: '#ffffff', border: '1px solid var(--color-border)', borderRadius: 6, padding: '5px 8px', cursor: 'pointer', color: 'var(--color-primary)' }}
                            >
                              <Eye size={14} />
                            </button>

                            {(() => {
                              const isLocked = job.status === 'FILLED' || job.status === 'COMPLETED';
                              return (
                                <button
                                  onClick={() => !isLocked && onEditJob && onEditJob(job)}
                                  disabled={isLocked}
                                  title={isLocked ? 'Tin đã nhận người hoặc hoàn thành không thể chỉnh sửa (AC5)' : 'Chỉnh sửa tin'}
                                  style={{
                                    background: isLocked ? '#F8FAFC' : '#ffffff',
                                    border: `1px solid ${isLocked ? '#E2E8F0' : 'var(--color-border)'}`,
                                    borderRadius: 6,
                                    padding: '5px 8px',
                                    cursor: isLocked ? 'not-allowed' : 'pointer',
                                    color: isLocked ? '#94A3B8' : '#475569',
                                    opacity: isLocked ? 0.5 : 1
                                  }}
                                >
                                  <Edit3 size={14} />
                                </button>
                              );
                            })()}

                            <button
                              onClick={() => handleToggleJobStatus(job.id, job.status)}
                              disabled={actionLoadingId === job.id}
                              style={{
                                background: isOpen ? '#FFF1F2' : '#F0FDF4',
                                border: `1px solid ${isOpen ? '#FECDD3' : '#BBF7D0'}`,
                                color: isOpen ? '#BE123C' : '#15803D',
                                borderRadius: 6,
                                padding: '5px 10px',
                                fontSize: 12,
                                fontWeight: 700,
                                cursor: 'pointer'
                              }}
                            >
                              {isOpen ? 'Đóng' : 'Mở lại'}
                            </button>
                          </div>
                        </td>
                      </tr>

                      {/* Wireframe requirement: REJECTED phải hiện moderation_reason */}
                      {isRejected && (
                        <tr style={{ background: '#FFF7F7', borderBottom: '1px solid #FEE2E2' }}>
                          <td colSpan={7} style={{ padding: '10px 16px', fontSize: 12.5, color: '#991B1B' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                              <AlertTriangle size={15} color="#DC2626" style={{ flexShrink: 0 }} />
                              <div>
                                <strong>Lý do Admin từ chối:</strong>{' '}
                                {job.moderation_reason || 'Nội dung tin tuyển dụng chưa đầy đủ thông tin hoặc mức thù lao không phù hợp quy định bảo vệ sinh viên.'}
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
