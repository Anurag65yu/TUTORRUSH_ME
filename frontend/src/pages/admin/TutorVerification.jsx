import { useEffect, useRef, useState } from 'react';
import {
  Search,
  CheckCircle,
  XCircle,
  Clock,
  GraduationCap,
  Eye,
  ShieldCheck,
  CalendarClock,
  Video,
} from 'lucide-react';
import AdminLayout from '../../layouts/AdminLayout.jsx';
import { api, errorMessage } from '../../services/api.js';

const applicationStatusLabel = (status) => status === 'SUBMITTED'
  ? 'Under review'
  : status === 'REMOVED'
    ? 'Removed'
  : status.replaceAll('_', ' ');

function TutorVerification() {
  const [tutors, setTutors] = useState([]);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('All');
  const [selectedTutor, setSelectedTutor] = useState(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [documentUrls, setDocumentUrls] = useState({});
  const [loadingDocumentId, setLoadingDocumentId] = useState('');
  const [loadingDetails, setLoadingDetails] = useState(false);
  const [loadingReviews, setLoadingReviews] = useState(false);
  const detailRequestId = useRef(0);
  const [savingInterview, setSavingInterview] = useState(false);
  const [updatingTutorId, setUpdatingTutorId] = useState('');
  const [removalReason, setRemovalReason] = useState('');
  const [removingTutor, setRemovingTutor] = useState(false);
  const [interviewForm, setInterviewForm] = useState({ scheduledAt: '', meetingUrl: '' });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    api.get('/admin/tutors', { params: { limit: 100 } })
      .then(({ data }) => {
        if (active) {
          setTutors(data.tutors.map((tutor) => ({
            id: tutor._id,
            name: tutor.userId?.name || 'Tutor',
            email: tutor.userId?.email || '',
            qualification: tutor.qualifications?.[0]?.title || 'Not provided',
            qualifications: tutor.qualifications || [],
            subject: (tutor.expertise || [])
              .map((item) => {
                const subjectName = item.subjectId?.name;
                const topics = [
                  ...(item.topicIds || []).map((topic) => topic.name),
                  ...(item.customTopics || []),
                ];
                return subjectName
                  ? `${subjectName}${topics.length ? `: ${topics.join(', ')}` : ''}`
                  : '';
              })
              .filter(Boolean)
              .join(', ') || 'Not provided',
            experience: `${tutor.experienceYears || 0} years`,
            applicationStatus: tutor.applicationStatus || (
              tutor.verificationStatus === 'APPROVED'
                ? 'APPROVED'
                : tutor.verificationStatus === 'REJECTED'
                  ? 'REJECTED'
                  : 'SUBMITTED'
            ),
            removalReason: tutor.removalReason || '',
            profileStatus: tutor.profileStatus,
            interview: tutor.interview || {},
          })));
        }
      })
      .catch((requestError) => {
        if (active) setError(errorMessage(requestError, 'Unable to load tutor applications.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  const prepareDocumentLink = async (tutorId, qualification) => {
    const key = `${tutorId}-${qualification._id}`;
    setLoadingDocumentId(key);
    setError('');
    try {
      const { data } = await api.get(
        `/admin/tutors/${tutorId}/qualifications/${qualification._id}/document`
      );
      setDocumentUrls((current) => ({ ...current, [key]: data.url }));
    } catch (requestError) {
      setError(errorMessage(requestError, 'Unable to open the qualification document.'));
    } finally {
      setLoadingDocumentId('');
    }
  };

  const prepareIdentityDocumentLink = async (tutorId) => {
    const key = `${tutorId}-identity`;
    setLoadingDocumentId(key);
    setError('');
    try {
      const { data } = await api.get(`/admin/tutors/${tutorId}/identity-document`);
      setDocumentUrls((current) => ({ ...current, [key]: data.url }));
    } catch (requestError) {
      setError(errorMessage(requestError, 'Unable to open the identity document.'));
    } finally {
      setLoadingDocumentId('');
    }
  };

  const openTutor = async (tutor) => {
    const requestId = ++detailRequestId.current;
    setRemovalReason('');
    setSelectedTutor({
      ...tutor,
      detail: null,
      reviews: [],
      reviewPage: 1,
      totalReviews: 0,
    });
    setLoadingDetails(true);
    setError('');
    setInterviewForm({
      scheduledAt: tutor.interview?.scheduledAt
        ? new Date(new Date(tutor.interview.scheduledAt).getTime() - new Date(tutor.interview.scheduledAt).getTimezoneOffset() * 60000).toISOString().slice(0, 16)
        : '',
      meetingUrl: tutor.interview?.meetingUrl || '',
    });
    try {
      const { data } = await api.get(`/admin/tutors/${tutor.id}`, {
        params: { limit: 10 },
      });
      if (requestId === detailRequestId.current) {
        setSelectedTutor((current) => current?.id === tutor.id
          ? {
              ...current,
              detail: data.tutor,
              qualifications: data.tutor.qualifications || [],
              applicationStatus: data.tutor.applicationStatus,
              interview: data.tutor.interview || {},
              removalReason: data.tutor.removalReason || '',
              reviews: data.reviews,
              reviewPage: data.page,
              reviewLimit: data.limit,
              totalReviews: data.totalReviews,
              rejectionReason: data.tutor.rejectionReason,
            }
          : current);
      }
    } catch (requestError) {
      if (requestId === detailRequestId.current) {
        setError(errorMessage(requestError, 'Unable to load tutor details.'));
      }
    } finally {
      if (requestId === detailRequestId.current) setLoadingDetails(false);
    }
  };

  const loadMoreReviews = async () => {
    if (!selectedTutor || loadingReviews) return;
    const tutorId = selectedTutor.id;
    const nextPage = (selectedTutor.reviewPage || 1) + 1;
    setLoadingReviews(true);
    try {
      const { data } = await api.get(`/admin/tutors/${tutorId}`, {
        params: { page: nextPage, limit: selectedTutor.reviewLimit || 10 },
      });
      setSelectedTutor((current) => current?.id === tutorId
        ? {
            ...current,
            reviews: [...current.reviews, ...data.reviews],
            reviewPage: data.page,
            totalReviews: data.totalReviews,
          }
        : current);
    } catch (requestError) {
      setError(errorMessage(requestError, 'Unable to load more tutor reviews.'));
    } finally {
      setLoadingReviews(false);
    }
  };

  const updateStatus = async (id, status) => {
    const rejectionReason = status === 'REJECTED'
      ? window.prompt('Why is this tutor application being rejected?')?.trim()
      : undefined;
    if (status === 'REJECTED' && !rejectionReason) return;

    setUpdatingTutorId(id);
    setError('');
    setMessage('');
    try {
      await api.patch(`/admin/tutors/${id}/verification`, {
        status,
        ...(rejectionReason ? { rejectionReason } : {}),
      });
      setTutors((previous) =>
        previous.map((tutor) => tutor.id === id
          ? { ...tutor, applicationStatus: status }
          : tutor)
      );
      setSelectedTutor((previous) =>
        previous?.id === id ? {
          ...previous,
          applicationStatus: status,
          ...(status === 'REJECTED' ? { rejectionReason } : {}),
        } : previous
      );
      setMessage(`Tutor application ${status === 'APPROVED' ? 'approved' : 'rejected'} successfully.`);
    } catch (requestError) {
      setError(errorMessage(requestError, 'Unable to update tutor verification.'));
    } finally {
      setUpdatingTutorId('');
    }
  };

  const removeTutor = async (event) => {
    event.preventDefault();
    if (!selectedTutor || !removalReason.trim()) return;

    setRemovingTutor(true);
    setError('');
    setMessage('');
    try {
      const { data } = await api.patch(`/admin/tutors/${selectedTutor.id}/removal`, {
        reason: removalReason.trim(),
      });
      setTutors((current) => current.map((tutor) => tutor.id === selectedTutor.id
        ? {
            ...tutor,
            applicationStatus: data.tutor.applicationStatus,
            profileStatus: data.tutor.profileStatus,
            removalReason: data.tutor.removalReason,
          }
        : tutor));
      setSelectedTutor((current) => current?.id === selectedTutor.id
        ? {
            ...current,
            applicationStatus: data.tutor.applicationStatus,
            removalReason: data.tutor.removalReason,
            detail: current.detail
              ? {
                  ...current.detail,
                  applicationStatus: data.tutor.applicationStatus,
                  profileStatus: data.tutor.profileStatus,
                  acceptingRequests: false,
                  removalReason: data.tutor.removalReason,
                }
              : current.detail,
          }
        : current);
      setMessage(`${selectedTutor.name} has been removed from the tutor programme. The tutor has been notified.`);
      setRemovalReason('');
    } catch (requestError) {
      setError(errorMessage(requestError, 'Unable to remove this tutor.'));
    } finally {
      setRemovingTutor(false);
    }
  };

  const completeInterview = async (tutor) => {
    setError('');
    setMessage('');
    try {
      const { data } = await api.patch(`/admin/tutors/${tutor.id}/interview/complete`);
      const updated = { ...tutor, applicationStatus: data.applicationStatus };
      setTutors((current) => current.map((item) => item.id === tutor.id ? updated : item));
      setSelectedTutor(updated);
      setMessage('Interview marked complete. Record the final application decision when ready.');
    } catch (requestError) {
      setError(errorMessage(requestError, 'Unable to mark the interview complete.'));
    }
  };

  const scheduleInterview = async (event) => {
    event.preventDefault();
    if (!selectedTutor) return;
    const scheduledAt = new Date(interviewForm.scheduledAt);
    if (!Number.isFinite(scheduledAt.getTime()) || scheduledAt <= new Date()) {
      setError('Choose a future date and time for the interview.');
      return;
    }
    setSavingInterview(true);
    setError('');
    setMessage('');
    try {
      const { data } = await api.patch(`/admin/tutors/${selectedTutor.id}/interview`, {
        scheduledAt: scheduledAt.toISOString(),
        meetingUrl: interviewForm.meetingUrl.trim(),
      });
      const updated = {
        ...selectedTutor,
        applicationStatus: data.applicationStatus,
        interview: data.interview,
      };
      setTutors((current) => current.map((tutor) =>
        tutor.id === selectedTutor.id ? updated : tutor
      ));
      setSelectedTutor(updated);
      setMessage('Online interview scheduled and tutor notified.');
    } catch (requestError) {
      setError(errorMessage(requestError, 'Unable to schedule the interview.'));
    } finally {
      setSavingInterview(false);
    }
  };

  const filteredTutors = tutors.filter((tutor) => {
    const matchesSearch = [
      tutor.name,
      tutor.email,
      tutor.qualification,
      tutor.subject,
    ]
      .join(' ')
      .toLowerCase()
      .includes(search.toLowerCase());

    const matchesFilter = filter === 'All' ||
      tutor.applicationStatus === filter;

    return matchesSearch && matchesFilter;
  });

  const pendingCount = tutors.filter(
    (tutor) => ['SUBMITTED', 'INTERVIEW_SCHEDULED', 'INTERVIEW_COMPLETED'].includes(tutor.applicationStatus)
  ).length;

  const verifiedCount = tutors.filter(
    (tutor) => tutor.applicationStatus === 'APPROVED'
  ).length;

  const rejectedCount = tutors.filter(
    (tutor) => tutor.applicationStatus === 'REJECTED'
  ).length;

  return (
    <AdminLayout>
      <div className="verification-page">
        <div className="verification-header">
          <div>
            <span className="verification-eyebrow">
              ADMINISTRATION
            </span>
            <h1>Tutor Verification</h1>
            <p>
              Review teaching applications, schedule online interviews, and record final decisions.
            </p>
          </div>

          <div className="verification-header-icon">
            <ShieldCheck size={34} />
          </div>
        </div>

        {error && <div className="verification-message" role="alert">{error}</div>}
        {message && (
          <div className="verification-message" role="status">
            <CheckCircle size={18} />
            <span>{message}</span>
            <button
              type="button"
              onClick={() => setMessage('')}
              aria-label="Dismiss message"
            >
              ×
            </button>
          </div>
        )}

        <div className="verification-stats">
          <div className="verification-stat-card">
            <div className="verification-stat-icon pending">
              <Clock size={22} />
            </div>
            <div>
              <span>Pending Review</span>
              <strong>{pendingCount}</strong>
            </div>
          </div>

          <div className="verification-stat-card">
            <div className="verification-stat-icon verified">
              <CheckCircle size={22} />
            </div>
            <div>
              <span>Verified Tutors</span>
              <strong>{verifiedCount}</strong>
            </div>
          </div>

          <div className="verification-stat-card">
            <div className="verification-stat-icon rejected">
              <XCircle size={22} />
            </div>
            <div>
              <span>Rejected</span>
              <strong>{rejectedCount}</strong>
            </div>
          </div>
        </div>

        <section className="verification-panel">
          <div className="verification-toolbar">
            <div>
              <h2>Verification Requests</h2>
              <p>Review the submitted tutor information.</p>
            </div>

            <div className="verification-search">
              <Search size={18} />
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search tutors..."
                aria-label="Search tutors"
              />
            </div>
          </div>

          <div className="verification-filters">
            {['All', 'SUBMITTED', 'INTERVIEW_SCHEDULED', 'INTERVIEW_COMPLETED', 'APPROVED', 'REJECTED', 'REMOVED', 'DRAFT'].map(
              (status) => (
                <button
                  type="button"
                  key={status}
                  className={
                    filter === status
                      ? 'verification-filter active'
                      : 'verification-filter'
                  }
                  onClick={() => setFilter(status)}
                >
                  {status === 'All' ? 'All' : applicationStatusLabel(status)}
                </button>
              )
            )}
          </div>

          {loading ? (
            <div className="verification-empty"><p>Loading tutor applications...</p></div>
          ) : filteredTutors.length === 0 ? (
            <div className="verification-empty">
              <GraduationCap size={42} />
              <h3>No tutors found</h3>
              <p>Try another search or verification filter.</p>
            </div>
          ) : (
            <div className="verification-table-wrapper">
              <table className="verification-table">
                <thead>
                  <tr>
                    <th>Tutor</th>
                    <th>Qualification</th>
                    <th>Experience</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>

                <tbody>
                  {filteredTutors.map((tutor) => (
                    <tr key={tutor.id}>
                      <td>
                        <div className="verification-tutor-cell">
                          <div className="verification-avatar">
                            {tutor.name.charAt(0)}
                          </div>
                          <div>
                            <strong>{tutor.name}</strong>
                            <span>{tutor.email}</span>
                          </div>
                        </div>
                      </td>

                      <td>
                        <span className="verification-qualification">
                          {tutor.qualification}
                        </span>
                        <span className="verification-subject">
                          {tutor.subject}
                        </span>
                      </td>

                      <td>{tutor.experience}</td>

                      <td>
                        <span
                          className={`verification-status verification-status-${tutor.applicationStatus.toLowerCase()}`}
                        >
                          {tutor.applicationStatus === 'APPROVED' ? (
                            <CheckCircle size={14} />
                          ) : tutor.applicationStatus === 'REJECTED' ? (
                            <XCircle size={14} />
                          ) : tutor.applicationStatus === 'REMOVED' ? (
                            <XCircle size={14} />
                          ) : (
                            <Clock size={14} />
                          )}
                          {applicationStatusLabel(tutor.applicationStatus)}
                        </span>
                      </td>

                      <td>
                        <div className="verification-actions">
                          <button
                            type="button"
                            className="verification-quick-approve"
                            onClick={() => openTutor(tutor)}
                            title="View details"
                            aria-label={`View ${tutor.name}`}
                          >
                            <Eye size={17} />
                          </button>

                          {tutor.applicationStatus === 'INTERVIEW_COMPLETED' && (
                            <>
                              <button
                                type="button"
                                className="verification-quick-reject"
                                onClick={() => updateStatus(tutor.id, 'APPROVED')}
                                disabled={Boolean(updatingTutorId)}
                                title="Approve application"
                                aria-label={`Approve ${tutor.name}`}
                              >
                                <CheckCircle size={17} />
                                <span>Accept</span>
                              </button>
                              <button
                                type="button"
                                className="verification-view-btn"
                                onClick={() => updateStatus(tutor.id, 'REJECTED')}
                                disabled={Boolean(updatingTutorId)}
                                title="Reject application"
                                aria-label={`Reject ${tutor.name}`}
                              >
                                <XCircle size={17} />
                                <span>Reject</span>
                              </button>
                            </>
                          )}
                          {['SUBMITTED', 'INTERVIEW_SCHEDULED'].includes(tutor.applicationStatus) && (
                            <>
                              <button
                                type="button"
                                className="verification-view-btn"
                                onClick={() => openTutor(tutor)}
                                title="Schedule interview"
                                aria-label={`Schedule interview for ${tutor.name}`}
                              >
                                <CalendarClock size={17} />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

        </section>

        {selectedTutor && (
          <div
            className="verification-modal-overlay"
            onClick={() => {
              detailRequestId.current += 1;
              setSelectedTutor(null);
            }}
          >
            <section
              className="verification-modal"
              role="dialog"
              aria-modal="true"
              aria-labelledby="verification-modal-title"
              onClick={(event) => event.stopPropagation()}
            >
              <div className="verification-modal-header">
                <div>
                  <h2 id="verification-modal-title">
                    Tutor Details
                  </h2>
                  <p>Review the submitted information.</p>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    detailRequestId.current += 1;
                    setSelectedTutor(null);
                  }}
                  aria-label="Close details"
                >
                  ×
                </button>
              </div>

              <div className="verification-detail-avatar">
                {selectedTutor.name.charAt(0)}
              </div>

              <h3 className="verification-detail-name">
                {selectedTutor.name}
              </h3>

              {loadingDetails && (
                <p className="verification-detail-loading" role="status">
                  Loading full tutor profile and reviews...
                </p>
              )}
              {selectedTutor.detail && (
                <>
                  <section className="verification-detail-section">
                    <h3>Professional profile</h3>
                    <div className="verification-detail-list">
                      <div><span>Phone</span><strong>{selectedTutor.detail.userId?.phone || 'Not provided'}</strong></div>
                      <div><span>Email verified</span><strong>{selectedTutor.detail.userId?.emailVerified ? 'Yes' : 'No'}</strong></div>
                      <div><span>Account status</span><strong>{selectedTutor.detail.userId?.accountStatus || 'Unknown'}</strong></div>
                      <div><span>Experience</span><strong>{selectedTutor.detail.experienceYears ?? 0} years</strong></div>
                      <div><span>Hourly rate</span><strong>{selectedTutor.detail.pricing?.hourlyRatePaise ? `${selectedTutor.detail.pricing.currency || 'INR'} ${((selectedTutor.detail.pricing.hourlyRatePaise || 0) / 100).toLocaleString('en-IN')}` : 'Not set yet'}</strong></div>
                      <div><span>Teaching mode</span><strong>{(selectedTutor.detail.teachingModes || []).join(', ') || 'Not provided'}</strong></div>
                      <div><span>Location</span><strong>{[selectedTutor.detail.location?.city, selectedTutor.detail.location?.state, selectedTutor.detail.location?.country].filter(Boolean).join(', ') || 'Not provided'}</strong></div>
                      <div><span>Accepting requests</span><strong>{selectedTutor.detail.acceptingRequests ? 'Online' : 'Offline'}</strong></div>
                      <div><span>Application submitted</span><strong>{selectedTutor.detail.applicationSubmittedAt ? new Date(selectedTutor.detail.applicationSubmittedAt).toLocaleString() : 'Not available'}</strong></div>
                      <div><span>Tutor profile state</span><strong>{selectedTutor.detail.profileStatus || 'DRAFT'}</strong></div>
                    </div>
                    <div className="verification-detail-bio">
                      <span>Professional introduction</span>
                      <p>{selectedTutor.detail.bio || 'No introduction provided.'}</p>
                    </div>
                  </section>

                  <section className="verification-detail-section">
                    <h3>Rating and reviews</h3>
                    <p className="verification-rating-summary">
                      {Number(selectedTutor.detail.ratingAverage || 0).toFixed(1)} / 5
                      {' · '}
                      {selectedTutor.detail.reviewCount || 0} {(selectedTutor.detail.reviewCount || 0) === 1 ? 'review' : 'reviews'}
                    </p>
                    {selectedTutor.reviews.length ? (
                      <div className="verification-review-list">
                        {selectedTutor.reviews.map((review) => (
                          <article className="verification-review" key={review._id}>
                            <div>
                              <strong>{review.studentId?.userId?.name || 'Student'}</strong>
                              <span>{new Date(review.createdAt).toLocaleDateString()}</span>
                            </div>
                            <strong>{review.rating} / 5</strong>
                            <p>{review.comment || 'No written comment.'}</p>
                          </article>
                        ))}
                      </div>
                    ) : (
                      <p className="verification-empty-reviews">No student reviews yet.</p>
                    )}
                    {selectedTutor.reviews.length < selectedTutor.totalReviews && (
                      <button
                        type="button"
                        className="verification-load-reviews"
                        onClick={loadMoreReviews}
                        disabled={loadingReviews}
                      >
                        {loadingReviews ? 'Loading...' : 'Load more reviews'}
                      </button>
                    )}
                  </section>
                </>
              )}

              <div className="verification-detail-list">
                <div>
                  <span>Email</span>
                  <strong>{selectedTutor.email}</strong>
                </div>

                <div>
                  <span>Qualification</span>
                  <strong>{selectedTutor.qualification}</strong>
                </div>

                <div>
                  <span>Subjects</span>
                  <strong>{selectedTutor.subject}</strong>
                </div>

                <div>
                  <span>Experience</span>
                  <strong>{selectedTutor.experience}</strong>
                </div>

                <div>
                  <span>Application status</span>
                  <strong>{applicationStatusLabel(selectedTutor.applicationStatus)}</strong>
                </div>
                {selectedTutor.rejectionReason && (
                  <div>
                    <span>Rejection reason</span>
                    <strong>{selectedTutor.rejectionReason}</strong>
                  </div>
                )}
                {selectedTutor.removalReason && (
                  <div>
                    <span>Removal reason</span>
                    <strong>{selectedTutor.removalReason}</strong>
                  </div>
                )}
                {selectedTutor.interview?.scheduledAt && (
                  <div>
                    <span>Online interview</span>
                    <strong>
                      {new Date(selectedTutor.interview.scheduledAt).toLocaleString()}
                    </strong>
                  </div>
                )}
                {selectedTutor.interview?.meetingUrl && (
                  <div>
                    <span>Interview meeting link</span>
                    <a href={selectedTutor.interview.meetingUrl} target="_blank" rel="noreferrer">
                      Open meeting link
                    </a>
                  </div>
                )}
              </div>

              {['SUBMITTED', 'INTERVIEW_SCHEDULED'].includes(selectedTutor.applicationStatus) && (
                <form className="verification-interview-form" onSubmit={scheduleInterview}>
                  <h3><Video size={17} /> Online interview</h3>
                  <label htmlFor="interview-scheduled-at">Interview date and time</label>
                  <input
                    id="interview-scheduled-at"
                    type="datetime-local"
                    value={interviewForm.scheduledAt}
                    onChange={(event) => setInterviewForm((current) => ({ ...current, scheduledAt: event.target.value }))}
                    required
                  />
                  <label htmlFor="interview-meeting-url">Secure meeting URL</label>
                  <input
                    id="interview-meeting-url"
                    type="url"
                    value={interviewForm.meetingUrl}
                    onChange={(event) => setInterviewForm((current) => ({ ...current, meetingUrl: event.target.value }))}
                    placeholder="https://..."
                    required
                  />
                  <button type="submit" className="btn btn-primary" disabled={savingInterview}>
                    <CalendarClock size={17} />
                    {savingInterview ? 'Scheduling...' : selectedTutor.applicationStatus === 'INTERVIEW_SCHEDULED' ? 'Reschedule interview' : 'Schedule interview'}
                  </button>
                </form>
              )}
              {selectedTutor.applicationStatus === 'INTERVIEW_SCHEDULED' &&
                selectedTutor.interview?.scheduledAt &&
                new Date(selectedTutor.interview.scheduledAt) <= new Date() && (
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => completeInterview(selectedTutor)}
                  >
                    <CheckCircle size={17} />
                    Mark interview complete
                  </button>
                )}
              {selectedTutor.applicationStatus === 'INTERVIEW_SCHEDULED' &&
                selectedTutor.interview?.scheduledAt &&
                new Date(selectedTutor.interview.scheduledAt) > new Date() && (
                  <p className="verification-interview-waiting">
                    The interview can be marked complete after its scheduled time.
                  </p>
                )}

              {selectedTutor.applicationStatus === 'APPROVED' &&
                selectedTutor.detail?.profileStatus === 'ACTIVE' && (
                  <form className="verification-removal-form" onSubmit={removeTutor}>
                    <h3>Remove tutor access</h3>
                    <p>
                      The tutor will no longer appear in recommendations or receive new requests.
                      Their account will remain available so they can read this reason.
                    </p>
                    <label htmlFor="tutor-removal-reason">Reason shown to the tutor</label>
                    <textarea
                      id="tutor-removal-reason"
                      value={removalReason}
                      onChange={(event) => setRemovalReason(event.target.value)}
                      maxLength={1000}
                      rows={4}
                      required
                    />
                    <button
                      type="submit"
                      className="btn btn-outline"
                      disabled={removingTutor || !removalReason.trim()}
                    >
                      {removingTutor ? 'Removing tutor...' : 'Remove as tutor'}
                    </button>
                  </form>
                )}

              <section className="verification-documents">
                <h3>Identity proof</h3>
                {selectedTutor.detail?.identityDocument?.hasDocument ? (
                  <div className="verification-document-row">
                    <div>
                      <strong>Government-issued identity document</strong>
                      <span>{selectedTutor.detail.identityDocument.name}</span>
                    </div>
                    {documentUrls[`${selectedTutor.id}-identity`] ? (
                      <a href={documentUrls[`${selectedTutor.id}-identity`]} target="_blank" rel="noreferrer">
                        Open document
                      </a>
                    ) : (
                      <button
                        type="button"
                        onClick={() => prepareIdentityDocumentLink(selectedTutor.id)}
                        disabled={loadingDocumentId === `${selectedTutor.id}-identity`}
                      >
                        {loadingDocumentId === `${selectedTutor.id}-identity` ? 'Preparing...' : 'View document'}
                      </button>
                    )}
                  </div>
                ) : (
                  <p>No identity document was uploaded.</p>
                )}
                <h3>Qualification documents</h3>
                {selectedTutor.qualifications.length ? (
                  selectedTutor.qualifications.map((qualification) => {
                    const key = `${selectedTutor.id}-${qualification._id}`;
                    return (
                      <div className="verification-document-row" key={qualification._id}>
                        <div>
                          <strong>{qualification.title}</strong>
                          <span>
                            {[qualification.subject && `Supports: ${qualification.subject}`, qualification.institution, qualification.year && `Passing year: ${qualification.year}`]
                              .filter(Boolean)
                              .join(' · ')}
                          </span>
                          <span>{qualification.hasDocument ? qualification.documentName : 'No document uploaded'}</span>
                        </div>
                        {qualification.hasDocument && (
                          documentUrls[key] ? (
                            <a href={documentUrls[key]} target="_blank" rel="noreferrer">
                              Open document
                            </a>
                          ) : (
                            <button
                              type="button"
                              onClick={() => prepareDocumentLink(selectedTutor.id, qualification)}
                              disabled={loadingDocumentId === key}
                            >
                              {loadingDocumentId === key ? 'Preparing...' : 'View document'}
                            </button>
                          )
                        )}
                      </div>
                    );
                  })
                ) : (
                  <p>No qualifications have been added.</p>
                )}
              </section>

              <div className="verification-modal-actions">
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => {
                    detailRequestId.current += 1;
                    setSelectedTutor(null);
                  }}
                >
                  Close
                </button>

                {selectedTutor.applicationStatus === 'INTERVIEW_COMPLETED' && (
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => updateStatus(selectedTutor.id, 'APPROVED')}
                  >
                    <CheckCircle size={17} />
                    Approve after interview
                  </button>
                )}
                {selectedTutor.applicationStatus === 'INTERVIEW_COMPLETED' && (
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => updateStatus(selectedTutor.id, 'REJECTED')}
                  >
                    <XCircle size={17} />
                    Reject application
                  </button>
                )}
              </div>
            </section>
          </div>
        )}
      </div>
    </AdminLayout>
  );
}

export default TutorVerification;